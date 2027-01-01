"""商家后端最小示例。直接执行只完成检查，不提交商品。Python 3.10+ 无需 pip。"""
import http.client
import json
import os
import ssl
from urllib.parse import urlsplit

def call(operation, fields=None):
    api = urlsplit(os.environ["ECO_API"])
    stage = os.getenv("ECO_ENV", "sandbox")
    if (api.scheme != "https" or not api.hostname or api.username or api.password or api.query
            or api.fragment or api.path != "/ads/api" or stage not in ("live","sandbox")):
        raise ValueError("请核对 HTTPS 站点、环境和 /ads/api 路径")
    if operation not in ("check","products","catalog","campaigns","list"):
        raise ValueError("不支持的操作")
    ctx = ssl.create_default_context(cafile=os.getenv("ECO_CA_FILE"))
    connection = http.client.HTTPSConnection(api.hostname, api.port, context=ctx, timeout=5)
    body = json.dumps({**(fields or {}), "environment": stage}).encode("utf-8")
    try:
        connection.request("POST", api.path + "/v3/" + operation, body, {
            "Content-Type": "application/json", "X-Site": os.environ["ECO_SITE"], "X-Key": os.environ["ECO_KEY"]})
        response = connection.getresponse()
        trace = response.getheader("X-Trace-Id", "")
        print(operation, response.status, trace)
        if response.status != 200:
            raise RuntimeError("请用追踪号查看站点回执")
        return json.load(response)
    finally:
        connection.close()

if __name__ == "__main__":
    try:
        call("check")
        print("连接通过，未提交商品。")
    except (KeyError, OSError, ValueError, http.client.HTTPException, RuntimeError):
        raise SystemExit("连接失败，请核对环境变量、证书、站点权限及追踪号。")
