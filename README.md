# Miro GPT

Chat locale per fare domande sui propri documenti. Il frontend React riceve la
risposta in streaming da FastAPI. Un agente LangGraph usa OpenAI, ricerca i
passaggi pertinenti nei documenti indicizzati in Chroma e può cercare sul web
con Tavily. SQLite conserva la cronologia e lo stato delle conversazioni.

## Avvio su Windows

Servono Python 3.14, [uv](https://docs.astral.sh/uv/), Node.js 24 con npm,
una chiave API OpenAI con accesso a `gpt-5.6-luna` e una chiave API Tavily.

Dalla cartella principale del repository, installa le dipendenze e crea il file di configurazione.

```powershell
uv sync --locked
npm.cmd ci --prefix frontend
Copy-Item .env.example .env
```

Il comando di copia serve alla prima configurazione. Se hai già un `.env`,
mantienilo e confrontalo con `.env.example`. Inserisci le tue chiavi
in `OPENAI_API_KEY` e `TAVILY_API_KEY`.

```powershell
npm.cmd run dev
```

Apri **http://127.0.0.1:5173**. Lo script avvia prima FastAPI sulla porta
8000, aspetta che risponda su `/health/live`, poi avvia Vite sulla porta
5173. Usa `Ctrl+C` per terminare lo script.

## Prova con un documento sintetico

1. Crea un file `demo.txt` che contenga la frase «Il progetto Aurora parte il 15 marzo».
2. Dalla schermata di una nuova chat, allega il file e attendi il completamento del caricamento.
3. Chiedi «Cerca nel documento allegato. Quando parte il progetto Aurora?».
4. Verifica che la risposta indichi il 15 marzo. Ricarica la pagina per ritrovare la cronologia.

I file SQLite e gli indici Chroma rimangono in locale. Il progetto è una demo
per uso locale e gli endpoint non richiedono autenticazione. Tieni il server su
loopback. Le chiamate a OpenAI e Tavily usano le chiavi del tuo account.

Licenza [MIT](LICENSE).
