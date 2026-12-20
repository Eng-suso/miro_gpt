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

## Avvio locale con Docker

Avvia Docker Desktop con i container Linux. Dalla root del repository, prepara
il file `.env` come descritto sopra e poi esegui questi comandi in PowerShell.

```powershell
docker build -t miro-gpt:local .
docker run --rm --name miro-gpt --env-file .env -p 127.0.0.1:8000:8000 -v miro-gpt-data:/state miro-gpt:local
```

Apri **http://127.0.0.1:8000**. Il container serve React e FastAPI sulla stessa
porta. Se la porta 8000 è già occupata, usa `-p 127.0.0.1:8080:8000` e apri
**http://127.0.0.1:8080**.

La build gira sul tuo computer. Le chiavi vengono passate al container solo
all'avvio. Con i percorsi predefiniti, il volume Docker `miro-gpt-data`
conserva SQLite e Chroma tra gli avvii. Il volume parte vuoto e rimane separato
dai dati creati con `npm.cmd run dev`.

## Prova con un documento sintetico

1. Crea un file `demo.txt` che contenga la frase «Il progetto Aurora parte il 15 marzo».
2. Dalla schermata di una nuova chat, allega il file e attendi il completamento del caricamento.
3. Chiedi «Cerca nel documento allegato. Quando parte il progetto Aurora?».
4. Verifica che la risposta indichi il 15 marzo. Ricarica la pagina per ritrovare la cronologia.

I file SQLite e gli indici Chroma rimangono in locale. Il progetto è una demo
per uso locale e gli endpoint non richiedono autenticazione. Tieni il server su
loopback. Le chiamate a OpenAI e Tavily usano le chiavi del tuo account.

## Test e GitHub Actions

Dopo aver installato le dipendenze, puoi eseguire tutti i controlli in locale
senza usare minuti GitHub Actions.

```powershell
uv run --locked python -m tests.run
uv run --locked ruff check .
uv run --locked mypy
npm.cmd run lint --prefix frontend
npm.cmd run build --prefix frontend
npm.cmd exec --prefix frontend -- playwright install chromium --only-shell
npm.cmd run test:e2e --prefix frontend
```

Il runner Python accetta anche `unit`, `integration` e `security` per
eseguire una suite alla volta. Playwright avvia FastAPI su
`http://127.0.0.1:8123` e usa un modello simulato con SQLite e Chroma
temporanei. I test usano dati sintetici e non richiedono chiavi API reali.
Ruff controlla errori Python e import inutilizzati. mypy parte da `rag.py`.
ESLint controlla l'uso degli hook di React e segnala le dipendenze mancanti.

Il [workflow CI/CD](.github/workflows/ci-cd.yml) si avvia manualmente da
**Actions → CI and ECR release → Run workflow**. Imposta la variabile
repository `CI_ON_PULL_REQUEST=true` quando vuoi eseguire la verifica
anche sulle pull request. Con `publish_image` attivo e il branch `main`
selezionato, il workflow pubblica su ECR dopo i test e lo smoke test del
container. Il tag include il commit e l'identificativo dell'esecuzione.

## Configura IAM e Amazon ECR

1. Nella regione AWS scelta, crea uno stack CloudFormation a partire da
   [infra/aws-ecr-oidc.json](infra/aws-ecr-oidc.json). Usa il nome esatto
   `OWNER/REPOSITORY` di GitHub e scegli un nome ECR disponibile. Per i
   repository con subject OIDC immutabile usa
   `OWNER@OWNER_ID/REPOSITORY@REPOSITORY_ID`. L'operazione
   richiede di confermare la creazione di risorse IAM.
2. Usa `CreateGitHubOidcProvider=true` solo se nell'account manca il provider
   IAM `token.actions.githubusercontent.com`. Se esiste già, tieni
   `false` e verifica che abbia l'audience `sts.amazonaws.com`.
3. In **Settings → Secrets and variables → Actions → Variables**, aggiungi
   `AWS_ROLE_ARN`, `AWS_REGION` ed `ECR_REPOSITORY` dagli output dello
   stack `PublisherRoleArn`, `AwsRegion` ed `EcrRepository`.
   Proteggi `main` e limita chi può aggiornare i workflow su quel branch.

Il ruolo usa [GitHub OIDC per AWS](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)
con repository, branch e audience esatti. Ha solo i
[permessi di pubblicazione ECR](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-push-iam.html)
per il repository dello stack. AWS può addebitare lo storage delle immagini.
ECR conserva l'immagine come artefatto di rilascio. L'app resta una demo locale.

Licenza [MIT](LICENSE).
