"""Ephemeral HTTPS publisher for local first-visit tests, no OS trust changes."""
import datetime as dt
import json, sys, ipaddress
from pathlib import Path
from cryptography import x509
from cryptography.hazmat.primitives import serialization as ser,hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID,ExtendedKeyUsageOID

def cert(label,key,issuer=None,signer=None):
    name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,label)])
    now=dt.datetime.now(dt.timezone.utc)
    info=x509.CertificateBuilder().subject_name(name).issuer_name(issuer or name).public_key(key.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(minutes=5)).not_valid_after(now+dt.timedelta(days=3))
    info=info.add_extension(x509.BasicConstraints(ca=issuer is None,path_length=None),True)
    if issuer:
        info=info.add_extension(x509.SubjectAlternativeName([x509.DNSName('localhost'),x509.IPAddress(ipaddress.ip_address('127.0.0.1'))]),False).add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),False)
    return info.sign(signer or key,hashes.SHA256())
out=Path(sys.argv[1]).resolve()
assert out.parent==Path('.runtime').resolve() and out.name.startswith('ws-ab-tls')
folder=out/'publisher-qa'
folder.mkdir(exist_ok=True)
a,b=[ec.generate_private_key(ec.SECP256R1()) for _ in range(2)]
ca=cert('Temporary publisher CA',a)
pub=cert('localhost',b,ca.subject,a)
(folder/'publisher-root.crt').write_bytes(ca.public_bytes(ser.Encoding.PEM))
(folder/'publisher.crt').write_bytes(pub.public_bytes(ser.Encoding.PEM))
(folder/'publisher.key').write_bytes(b.private_bytes(ser.Encoding.PEM,ser.PrivateFormat.PKCS8,ser.NoEncryption()))
print('Two isolated issuers. The visitor is never provisioned with a site leaf.')
