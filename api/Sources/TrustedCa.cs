using System.Net.Security;
using System.Security.Cryptography.X509Certificates;

namespace api.Sources;

// Trusting one private certificate authority for one HttpClient.
//
// Containers don't trust your private CAs (see LEARNINGS.md): the home root CA is
// only installed on your PC and phone, and Pi-hole signs its HTTPS certificate with
// its own CA (tls_ca.crt). Rather than turning certificate checks off, this accepts
// a server certificate only if it chains to that one root, and to nothing else.
public static class TrustedCa
{
    public static HttpMessageHandler CreateHandler(string? caCertificatePath)
    {
        var handler = new SocketsHttpHandler();
        if (string.IsNullOrWhiteSpace(caCertificatePath)) return handler; // normal system trust

        var root = X509CertificateLoader.LoadCertificateFromFile(caCertificatePath);
        handler.SslOptions.RemoteCertificateValidationCallback = (_, certificate, _, errors) =>
            IsTrusted(root, certificate as X509Certificate2, errors);
        return handler;
    }

    public static bool IsTrusted(X509Certificate2 root, X509Certificate2? certificate, SslPolicyErrors errors)
    {
        if (errors == SslPolicyErrors.None) return true; // already trusted by the system
        // A wrong hostname or no certificate at all is never OK, whoever signed it.
        if (certificate is null || (errors & ~SslPolicyErrors.RemoteCertificateChainErrors) != 0) return false;

        using var chain = new X509Chain();
        chain.ChainPolicy.TrustMode = X509ChainTrustMode.CustomRootTrust; // only our root counts
        chain.ChainPolicy.CustomTrustStore.Add(root);
        chain.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck; // a home CA publishes no revocation list
        return chain.Build(certificate);
    }
}
