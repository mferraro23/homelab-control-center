using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace api.Tests;

// The API as the tests run it: the same Program.cs, with the background poller
// turned off, so a test never calls your real cluster or Pi-hole (on your laptop,
// user-secrets and the kubeconfig would otherwise point it at them).
public class ApiFactory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder) =>
        builder.UseSetting("Polling:Enabled", "false");
}
