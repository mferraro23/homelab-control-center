using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Extensions.Options;

namespace api.Auth;

public class AuthOptions
{
    public const string Section = "Auth";

    // The one password that unlocks the controls (light toggles, later Pi-hole pause).
    // From the dashboard-sources Secret in the pod, user-secrets on a laptop.
    // Not set = controls are turned off entirely. Viewing never needs it.
    public string? Password { get; set; }

    // How long a sign-in lasts without being used. Each use extends it (sliding),
    // so a wall tablet that's used now and then stays signed in.
    public int SessionDays { get; set; } = 30;

    // Login attempts allowed per minute, for everyone together.
    public int LoginAttemptsPerMinute { get; set; } = 5;
}

// Who may *change* things. Viewing the dashboard stays open to anyone on the network
// (the wall tablet shouldn't need a login to show nodes); only endpoints that act on
// the real world (turning a light on) need a sign-in.
//
// How it works:
// 1. POST /api/auth/login with the password. If it matches, the API sets a cookie:
//    HttpOnly (JavaScript can't read it), SameSite=Strict (the browser won't send it
//    on requests started by another site), Secure on HTTPS.
// 2. Command endpoints require that cookie (RequireAuthorization) AND a custom header
//    (X-Homelab-Request). A page on another site can't add a custom header to a
//    request to us without a CORS preflight, which this API never approves, so the
//    header proves the request came from our own page. That's the CSRF defence;
//    SameSite=Strict is the second layer.
// 3. Login attempts are rate limited, so the password can't be guessed quickly.
public static class ControlsAuth
{
    public const string CookieName = "homelab.auth";
    public const string RequestHeader = "X-Homelab-Request";
    public const string LoginRateLimit = "login";

    public static IServiceCollection AddControlsAuth(this IServiceCollection services, IConfiguration configuration)
    {
        services.Configure<AuthOptions>(configuration.GetSection(AuthOptions.Section));

        services
            .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
            .AddCookie(options =>
            {
                options.Cookie.Name = CookieName;
                options.Cookie.HttpOnly = true;
                options.Cookie.SameSite = SameSiteMode.Strict;
                // Secure on https://dash.lan; still works on http://localhost in dev.
                options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
                options.SlidingExpiration = true;
                // An API answers 401/403. The default would redirect to a login *page*,
                // which a fetch() call can't do anything with.
                options.Events.OnRedirectToLogin = context =>
                {
                    context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                    return Task.CompletedTask;
                };
                options.Events.OnRedirectToAccessDenied = context =>
                {
                    context.Response.StatusCode = StatusCodes.Status403Forbidden;
                    return Task.CompletedTask;
                };
            });
        services.AddOptions<CookieAuthenticationOptions>(CookieAuthenticationDefaults.AuthenticationScheme)
            .Configure<IOptions<AuthOptions>>((cookie, auth) =>
                cookie.ExpireTimeSpan = TimeSpan.FromDays(auth.Value.SessionDays));
        services.AddAuthorization();

        // A few login attempts a minute (5 by default), for everyone together. Per-IP
        // limits would be pointless here: behind Traefik every request comes from
        // Traefik's address.
        services.AddRateLimiter(_ => { });
        services.AddOptions<RateLimiterOptions>()
            .Configure<IOptions<AuthOptions>>((options, auth) =>
            {
                options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
                options.AddFixedWindowLimiter(LoginRateLimit, limiter =>
                {
                    limiter.PermitLimit = auth.Value.LoginAttemptsPerMinute;
                    limiter.Window = TimeSpan.FromMinutes(1);
                    limiter.QueueLimit = 0;
                });
            });

        return services;
    }

    public static void MapAuthEndpoints(this WebApplication app)
    {
        // What the UI needs to decide whether to show toggles or a "Sign in" hint.
        app.MapGet("/api/auth/me", (HttpContext http, IOptions<AuthOptions> auth) => Results.Ok(new
        {
            ControlsEnabled = IsEnabled(auth.Value),
            SignedIn = http.User.Identity?.IsAuthenticated == true,
        }));

        app.MapPost("/api/auth/login", async (LoginRequest request, HttpContext http, IOptions<AuthOptions> auth) =>
        {
            if (!IsEnabled(auth.Value))
            {
                return Results.Problem(
                    title: "Controls are turned off",
                    detail: "Set Auth__Password on the API to turn on sign-in and controls.",
                    statusCode: StatusCodes.Status403Forbidden);
            }
            if (!PasswordMatches(request.Password, auth.Value.Password!))
            {
                return Results.Problem(title: "Wrong password", detail: "That password isn't right.",
                    statusCode: StatusCodes.Status401Unauthorized);
            }

            var identity = new ClaimsIdentity([new Claim(ClaimTypes.Name, "owner")],
                CookieAuthenticationDefaults.AuthenticationScheme);
            await http.SignInAsync(new ClaimsPrincipal(identity), new AuthenticationProperties { IsPersistent = true });
            return Results.NoContent();
        })
        .RequireRateLimiting(LoginRateLimit)
        .AddEndpointFilter(RequireOwnPage);

        app.MapPost("/api/auth/logout", async (HttpContext http) =>
        {
            await http.SignOutAsync();
            return Results.NoContent();
        })
        .AddEndpointFilter(RequireOwnPage);
    }

    // Add to every endpoint that changes something: signed in, from our own page.
    public static RouteHandlerBuilder RequireControls(this RouteHandlerBuilder endpoint) =>
        endpoint.RequireAuthorization().AddEndpointFilter(RequireOwnPage);

    // The CSRF check: only our own page's fetch() calls send this header.
    public static async ValueTask<object?> RequireOwnPage(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        if (!context.HttpContext.Request.Headers.ContainsKey(RequestHeader))
        {
            return Results.Problem(title: "Missing request header",
                detail: $"Commands must come from the dashboard itself (the {RequestHeader} header).",
                statusCode: StatusCodes.Status400BadRequest);
        }
        return await next(context);
    }

    public static bool IsEnabled(AuthOptions options) => !string.IsNullOrEmpty(options.Password);

    // Compares in constant time, so how long a wrong guess takes doesn't reveal how
    // much of it was right. Hashing first makes both sides the same length.
    public static bool PasswordMatches(string? attempt, string password) =>
        CryptographicOperations.FixedTimeEquals(
            SHA256.HashData(Encoding.UTF8.GetBytes(attempt ?? "")),
            SHA256.HashData(Encoding.UTF8.GetBytes(password)));

    public record LoginRequest(string? Password);
}
