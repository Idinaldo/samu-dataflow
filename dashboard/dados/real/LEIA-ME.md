# Saída real da API

Esta pasta guarda a resposta real da API, salva em arquivo. O painel lê:

- `execucoes.json`: resposta do `POST /execucoes`
- `ocorrencias.json`: resposta do `GET /ocorrencias`

Com o projeto rodando pelo Docker Compose (API em `localhost:8080`), rode na raiz do repositório:

```bash
curl -s -X POST http://localhost:8080/execucoes \
  -H "X-API-Key: local-only-development-key" \
  -o dashboard/dados/real/execucoes.json

curl -s "http://localhost:8080/ocorrencias?tamanhoPagina=100" \
  -H "X-API-Key: local-only-development-key" \
  -o dashboard/dados/real/ocorrencias.json
```

Rode o POST primeiro, senão o banco final fica vazio. Se você trocou a `API_KEY` no `.env`, use a sua no lugar.
