# Offline preparation only. Keys are generated in memory on the packaging PC.
function New-AdEcoRandomKey {
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $bytes = [byte[]]::new(32)
    try {
        $rng.GetBytes($bytes)
        return [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
    } finally {
        [Array]::Clear($bytes, 0, $bytes.Length)
        $rng.Dispose()
    }
}

function New-AdEcoSiteIdentity {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Address)

    $ErrorActionPreference = 'Stop'
    if (-not ('System.Security.Cryptography.X509Certificates.CertificateRequest' -as [type]) -or
        -not ('System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder' -as [type])) {
        throw '生成配套部署包需要 .NET Framework 4.7.2 或更高版本。请在装有 .NET Framework 4.8 的 Windows 电脑上重试。'
    }
    $san = [System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $ip = $null
    if ($Address -ieq 'localhost') {
        $san.AddDnsName('localhost')
    } elseif ([Net.IPAddress]::TryParse($Address, [ref]$ip) -and
              $ip.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and
              $ip.ToString() -ceq $Address) {
        $san.AddIpAddress($ip)
    } else {
        throw '生成站点证书时请填写完整的 IPv4 地址或 localhost。'
    }

    $cert = $null
    $pfx = $null
    $hash = [System.Security.Cryptography.SHA256]::Create()
    $rsa = [System.Security.Cryptography.RSACng]::new(3072)
    try {
        $request = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new(
            "CN=$Address", $rsa, [System.Security.Cryptography.HashAlgorithmName]::SHA256,
            [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
        $extensions = $request.CertificateExtensions
        $extensions.Add($san.Build())
        $extensions.Add([System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false, $false, 0, $true))
        $usage = [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::DigitalSignature -bor
                 [System.Security.Cryptography.X509Certificates.X509KeyUsageFlags]::KeyEncipherment
        $extensions.Add([System.Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new($usage, $true))
        $purposes = [System.Security.Cryptography.OidCollection]::new()
        [void]$purposes.Add([System.Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
        $extensions.Add([System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($purposes, $false))
        $now = [DateTimeOffset]::UtcNow
        $cert = $request.CreateSelfSigned($now.AddMinutes(-5), $now.AddDays(180))
        if (-not $cert.HasPrivateKey) { throw '无法为站点生成独立私钥。' }
        $password = New-AdEcoRandomKey
        $pfx = $cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Pkcs12, $password)
        $base64 = [Convert]::ToBase64String($cert.RawData)
        $lines = [regex]::Matches($base64, '.{1,64}') | ForEach-Object { $_.Value }
        $lf = [char]10
        return [pscustomobject]@{
            publicPem   = @('-----BEGIN CERTIFICATE-----', ($lines -join $lf), '-----END CERTIFICATE-----', '') -join $lf
            pfxBase64   = [Convert]::ToBase64String($pfx)
            passphrase  = $password
            fingerprint = [BitConverter]::ToString($hash.ComputeHash($cert.RawData)).Replace('-', '').ToLowerInvariant()
        }
    } finally {
        if ($pfx) { [Array]::Clear($pfx, 0, $pfx.Length) }
        if ($cert) { $cert.Dispose() }
        $rsa.Dispose()
        $hash.Dispose()
    }
}
