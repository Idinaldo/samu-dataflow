"""Gera os JSON de demonstracao do dashboard a partir da amostra do CIE.

Replica, de forma simplificada, as regras do Transformador.cs (pulso192) e
grava os arquivos no mesmo formato das respostas da API:
  - execucoes.json  -> lista de ExecucaoResponse (uma execucao por mes)
  - ocorrencias.json -> PaginaOcorrenciasResponse com uma amostra das ocorrencias

Uso: python3 -I gerar_demo.py <csv> <pasta_saida>
"""
import csv
import hashlib
import json
import random
import re
import sys
import unicodedata
import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

TAMANHO_AMOSTRA = 8000
SEMENTE = 192

ORIGENS = {
    "RESIDENCIAL": "RESIDENCIAL",
    "VIA PUBLICA": "VIA PÚBLICA",
    "UNIDADE DE SAUDE": "UNIDADE DE SAÚDE",
    "ESTAB PR": "ESTAB PR",
    "ESTAB PU": "ESTAB PU",
    "ILPS": "ILPS",
    "ANI/ALI": "ANI/ALI",
}


def sem_acento(texto):
    d = unicodedata.normalize("NFD", texto or "")
    return "".join(c for c in d if unicodedata.category(c) != "Mn")


def normalizar(texto):
    return re.sub(r"\s+", " ", sem_acento(texto)).strip().upper()


def limpar_endereco(texto):
    if not texto or not texto.strip():
        return ""
    t = unicodedata.normalize("NFC", sem_acento(texto)).upper()
    t = re.sub(r"\s*\(\s*", " (", t)
    t = re.sub(r"\s*\)", ")", t)
    t = re.sub(r"\)(?=\S)", ") ", t)
    t = re.sub(r"\s*-\s*", " ", t)
    t = re.sub(r"\b(BR|PE)(\d)", r"\1 \2", t)
    t = re.sub(r"\s+", " ", t)
    return t.strip()


def extrair_codigo(valor):
    if not valor or not valor.strip():
        return ""
    return valor.split("/", 1)[0].strip().upper()


def separar_desfecho(valor):
    if not valor or not valor.strip():
        return None, ""
    m = re.match(r"^\s*(\d+)\.\s*(.*)$", valor)
    if not m:
        return None, valor.strip()
    return int(m.group(1)), m.group(2).strip()


def parsear_idade(valor):
    if not valor or not valor.strip():
        return None
    m = re.search(r"-?\d+", valor)
    return int(m.group()) if m else None


def sha(*partes):
    return hashlib.sha256("|".join(partes).encode()).hexdigest()


def guid(rng):
    return str(uuid.UUID(int=rng.getrandbits(128), version=4))


def transformar(linhas):
    """Aplica as regras e devolve (ocorrencias, rejeicoes) de um lote."""
    chaves = Counter(sha(l["data"], l["hora_minuto"], l["endereco"]) for _, l in linhas if l["endereco"])
    duplicatas = {k for k, n in chaves.items() if n > 1}
    vistos = set()
    ocorrencias, rejeicoes = [], []

    for num, l in linhas:
        if "TESTE" in (l["tipo"] + l["subtipo"]).upper():
            rejeicoes.append({"linha": num, "regra": "R01"})
            continue
        h = sha(*l.values())
        if h in vistos:
            rejeicoes.append({"linha": num, "regra": "R02"})
            continue
        vistos.add(h)
        try:
            data_hora = datetime.strptime(f"{l['data']} {l['hora_minuto']}", "%Y-%m-%d %H:%M:%S")
        except ValueError:
            rejeicoes.append({"linha": num, "regra": "R03"})
            continue

        codigo, desfecho = separar_desfecho(l["motivo_desfecho"])
        sexo = {"MASCULINO": "MASCULINO", "FEMININO": "FEMININO"}.get(normalizar(l["sexo"]), "NAO_INFORMADO")
        idade = parsear_idade(l["idade"])
        sinal = []

        if idade is not None and (idade < 0 or idade > 110):
            idade = None
            sinal.append("idade_invalida")

        origem = ORIGENS.get(normalizar(l["origem_chamado"]))
        if origem is None:
            origem = "NAO INFORMADO"
            sinal.append("origem_chamado_invalida")

        municipio = limpar_endereco(l["municipio"])
        bairro = limpar_endereco(l["bairro"])
        if municipio != "RECIFE":
            sinal.append("local_invalido")
        if not l["bairro"].strip():
            sinal.append("bairro_invalido")

        subtipo = extrair_codigo(l["subtipo"]) or "NAO INFORMADO"
        tipo = extrair_codigo(l["tipo"])
        desf_norm = normalizar(desfecho)
        if codigo == 2 or "TROTE" in desf_norm:
            sinal.append("trote")
        if codigo == 3 or "SOLICITACAO DUPLICADA" in desf_norm:
            sinal.append("duplicata_operacional")
        if l["endereco"] and sha(l["data"], l["hora_minuto"], l["endereco"]) in duplicatas:
            sinal.append("possivel_duplicata")
        if normalizar(tipo) == "OBSTETRICA" and sexo == "MASCULINO":
            sinal.append("incoerencia_tipo_sexo")
        motivo = l["motivo_finalizacao"].strip() or None
        if normalizar(motivo) == "CANCELADA" and "CONCLUIDA COM EXITO" in desf_norm:
            sinal.append("incoerencia_finalizacao_desfecho")

        ocorrencias.append({
            "dataHora": data_hora.strftime("%Y-%m-%dT%H:00:00") + "-03:00",  # hora cheia: reduz risco de reidentificacao
            "municipio": municipio,
            "bairro": bairro,
            "origemChamado": origem,
            "tipo": tipo,
            "subtipo": subtipo,
            "sexo": sexo,
            "idade": idade,
            "motivoFinalizacao": motivo,
            "codigoDesfecho": codigo,
            "desfecho": desfecho,
            "sinalizacoes": sinal,
        })
    return ocorrencias, rejeicoes


def main(caminho_csv, saida):
    rng = random.Random(SEMENTE)
    with open(caminho_csv, encoding="utf-8") as f:
        linhas = [(i + 2, l) for i, l in enumerate(csv.DictReader(f, delimiter=";"))]

    # Uma execucao do ETL por mes: os numeros sao calculados de verdade,
    # so os horarios de inicio/fim sao simulados.
    por_mes = defaultdict(list)
    for num, l in linhas:
        por_mes[l["data"][:7]].append((num, l))

    execucoes, todas = [], []
    for mes in sorted(por_mes):
        lote = por_mes[mes]
        ocorrencias, rejeicoes = transformar(lote)
        todas.extend(ocorrencias)
        ano, m = map(int, mes.split("-"))
        proximo = datetime(ano + (m == 12), m % 12 + 1, 1, 2, 0, tzinfo=timezone.utc) + timedelta(hours=5)
        duracao = timedelta(seconds=round(len(lote) / 900 + rng.uniform(4, 9), 1))
        execucoes.append({
            "id": guid(rng),
            "inicio": proximo.isoformat().replace("+00:00", "Z"),
            "fim": (proximo + duracao).isoformat().replace("+00:00", "Z"),
            "status": "concluida",
            "totalLidos": len(lote),
            "totalCarregados": len(ocorrencias),
            "totalRejeitados": len(rejeicoes),
            "porRegra": dict(Counter(r["regra"] for r in rejeicoes)),
            "rejeicoes": rejeicoes,
        })

    # Amostra aleatoria (o arquivo inteiro passaria de 40 MB no navegador).
    # O id vai na frente para manter a ordem de campos do OcorrenciaResponse.
    amostra_final = [
        {"id": guid(rng), **o}
        for o in sorted(rng.sample(todas, TAMANHO_AMOSTRA), key=lambda o: o["dataHora"])
    ]

    pagina = {
        "itens": amostra_final,
        "pagina": 1,
        "tamanhoPagina": len(amostra_final),
        "total": len(amostra_final),
    }

    with open(f"{saida}/execucoes.json", "w", encoding="utf-8") as f:
        json.dump(execucoes, f, ensure_ascii=False, indent=1)
    with open(f"{saida}/ocorrencias.json", "w", encoding="utf-8") as f:
        json.dump(pagina, f, ensure_ascii=False, separators=(",", ":"))

    sinais = Counter(s for o in todas for s in o["sinalizacoes"])
    print("ocorrencias tratadas:", len(todas), "| amostra:", len(amostra_final))
    print("rejeicoes:", sum(e["totalRejeitados"] for e in execucoes), [e["porRegra"] for e in execucoes])
    print("sinalizacoes:", sinais.most_common())


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
