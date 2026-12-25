from contextvars import ContextVar
from openjarvis.server import app
from openjarvis.engine.openai_compat_engines import LlamaCppEngine

budget = ContextVar('oj_budget', default=None)
levels = {0, 256, 512, 1024, 2048, 4096, 8192, -1}

class PerMessageBudget:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or scope['path'] != '/v1/chat/completions':
            return await self.app(scope, receive, send)
        raw = dict(scope['headers']).get(b'x-oj-thinking', b'')
        value = next((v for v in levels if str(v).encode() == raw), None)
        token = budget.set(value)
        try:
            await self.app(scope, receive, send)
        finally:
            budget.reset(token)

create = app.create_app
def configured(*args, **kwargs):
    server = create(*args, **kwargs)
    server.add_middleware(PerMessageBudget)
    return server
app.create_app = configured

def with_budget(method):
    def forward(url, **kwargs):
        data = kwargs.get('json')
        value = budget.get()
        if value is not None and isinstance(data, dict) and data.get('model') == 'qwen4-35b-a3b-atx':
            data['thinking_budget_tokens'] = value
        return method(url, **kwargs)
    return forward

initialize = LlamaCppEngine.__init__
def init(self, *args, **kwargs):
    initialize(self, *args, **kwargs)
    client = self._client
    if client.base_url.host in ('localhost','127.0.0.1') and client.base_url.port == 8080:
        client.post = with_budget(client.post)
        stream = client.stream
        client.stream = lambda method, url, **kw: with_budget(lambda path, **opts: stream(method,path,**opts))(url,**kw)
LlamaCppEngine.__init__ = init
