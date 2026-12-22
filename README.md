# Miro GPT

## Project overview

Miro GPT is an AI chat application for asking questions about your own documents. You can upload a file, ask a question in a browser, and see the answer appear as it is written. For example, you can upload a project brief and ask when the project starts.

I built it to learn what it takes to bring an AI application from source code to a working cloud environment. That meant building the product, testing it, packaging it for release, and working through the permissions, deployment, and operating costs of running it on AWS.

## What I built

- **An interactive web app.** The React interface streams replies and lets users revisit, rename, or delete conversations. SQLite stores chat history and conversation state between runs when its storage is kept.
- **An AI assistant with tools.** The OpenAI-powered assistant can search the web with Tavily, look up passages from uploaded documents, and save or recall notes within a conversation.
- **Document search by meaning.** The backend extracts text from files such as PDFs and Word documents, splits it into passages, and uses ChromaDB to find passages related to the question. The search stays within the current conversation. Those passages give the model context for its answer.
- **A tested, deployable package.** Automated checks cover backend behavior, security safeguards, and a browser workflow. Docker packages the web interface and server together. On AWS, the backend can fetch encrypted API keys at startup.
- **A private AWS staging demo.** I manually deployed the application to an EC2 virtual server and accessed it privately from my computer. This is my reported staging result. The repository shows the release workflow and application configuration. The automated tests run with simulated services.

## From code to a working cloud application

| Stage | What I did and why |
| --- | --- |
| 1. Develop the app | Built the React interface and FastAPI backend so users could upload documents and receive answers as they were generated. |
| 2. Connect the AI tools | Connected OpenAI, document search, and Tavily so the assistant could look up information before answering. |
| 3. Test the behavior | Used synthetic documents and simulated services to check uploads, streamed replies, and saved history without paid API calls. |
| 4. Package with Docker | Bundled the interface and backend in one image, a reusable package that runs with the same dependencies on the server. |
| 5. Automate verification | Configured GitHub Actions to check the code, build the interface, and run browser tests before publication. |
| 6. Publish the release | Added a manual release action on the main branch that checks the container starts and publishes a versioned image to Amazon ECR. |
| 7. Configure the server | Set up an EC2 instance to run the staging container independently of my laptop. |
| 8. Separate permissions | Used AWS access controls for publishing and runtime access. Added Parameter Store retrieval so application keys can be supplied when the container starts. |
| 9. Deploy to staging | Started the published container on EC2 manually. The image tag identifies which build was deployed. |
| 10. Access it privately | Opened the staging app from my computer over a private connection, keeping its unauthenticated web port off the public internet. |
| 11. Manage costs | Separated running time from retained storage when choosing the instance size and deciding what to keep between sessions. |

```mermaid
flowchart LR
    A["Source code on GitHub"] --> B["GitHub Actions runs checks"]
    B --> C["Docker builds and checks the image"]
    C --> D["Amazon ECR stores the release"]
    D -->|Manual deploy| E["App runs on EC2"]
    F["Parameter Store"] -->|API keys at startup| E
    G["My browser"] -->|Private access| E
```

## Technologies and tools

| Technology | What it is | How I used it | Why it matters |
| --- | --- | --- | --- |
| Python | A programming language | Wrote the backend and tests | Keeps application logic testable |
| FastAPI | A Python web framework | Handled uploads, chat streaming, and history | Connects the browser to the backend |
| React and TypeScript | Tools for building web interfaces | Built the chat, composer, and conversation sidebar | Makes the app interactive |
| LangChain and LangGraph | Libraries for connecting models and tools | Built a workflow that lets the assistant call tools and resume conversations | Gives the model a way to look things up |
| OpenAI and Tavily | AI generation and web search services | Generated answers and searched the web | Supports responses that draw on external information |
| ChromaDB | A database for finding related text | Indexed passages from uploaded files | Finds related wording and ideas |
| SQLite | A database stored in local files | Saved chat history and conversation state | Keeps earlier conversations available |
| unittest and Playwright | Python and browser testing tools | Checked backend behavior and the upload-to-chat flow | Catches regressions before release |
| Docker and GitHub Actions | Packaging and automation tools | Built and checked the same runnable application package before publishing | Makes releases repeatable |
| AWS EC2 and Amazon ECR | A virtual server and an image registry | Ran the staging app on EC2 and used ECR to store releases | Separates publishing a build from running it |
| AWS IAM | AWS permissions and identity controls | Defined a publisher role in infrastructure code and designed runtime access around the server's own role | Separates release and runtime privileges |
| AWS Systems Manager Parameter Store and Boto3 | A configuration store and the AWS library for Python | Loaded encrypted API keys when the backend started | Keeps key values out of the source and build |

## Engineering challenges I solved

| Problem | Solution | Outcome |
| --- | --- | --- |
| Testing chat could depend on live services | Simulated model and storage inputs where needed and used synthetic files | The tests can run without real provider keys |
| The browser and server had separate builds | Built React first and copied its output into the FastAPI image | One container serves the whole application |
| GitHub needed permission to publish images | Added a dedicated ECR role template scoped to the repository and main branch. The current workflow authenticates with AWS keys stored in GitHub Actions secrets | The repository contains a narrower role-based path for a future switch |
| API keys were needed only at runtime | Read the two encrypted parameters with Boto3, cached them in the process, and rejected missing values | Keys can be managed separately from application releases |
| The container needed AWS access | Used Boto3's standard credential lookup. On EC2, the container needs access to temporary credentials from the instance role | The staging design can use Parameter Store without baked-in AWS keys |
| The app had no user login | Kept staging access private and added a startup guard against running in production mode | The app can be demonstrated without opening its web port publicly |
| A failed start could have several causes | Used an image startup check and tested secret validation, access denial, and service outages separately | Build and credential failures have clearer diagnostic paths |
| Idle infrastructure could keep costing money | Distinguished server uptime from retained disks and registry storage | I could plan short demo sessions and keep only the state I needed |

## Skills demonstrated

| Skill | Evidence |
| --- | --- |
| Software engineering | Built and integrated an upload, chat, and history flow across browser and server |
| AI engineering | Connected model tool calls, document retrieval, and conversation state |
| Cloud engineering | Ran a private staging deployment and configured runtime secret retrieval |
| DevOps | Built a Docker release and automated verification and registry publication |
| Cybersecurity | Scoped AWS permissions in an IAM template, separated credentials from builds, and tested failure on missing or inaccessible secrets |
| Testing and quality assurance | Wrote unit, integration, defensive, and browser tests with simulated dependencies |
| Technical problem solving | Isolated startup, access, and validation failures and considered cost beyond the running instance |

## Current status and future improvements

Miro GPT is an engineering laboratory with a manually deployed and privately accessed AWS staging environment, as reported above. The backend has no user authentication and blocks production mode. Release checks and image publishing are automated. Deploying a new image to EC2 is a separate manual step.

Future work includes adding authentication and per-user access controls, automating deployment and rollback, defining more of the staging infrastructure as code, switching the publisher workflow to short-lived GitHub-to-AWS credentials, and measuring where the single-server design needs to scale.


[Application backend](app.py) · [AI workflow](agent.py) · [Credential loading](settings.py) · [Release workflow](.github/workflows/ci-cd.yml) · [IAM and ECR template](infra/aws-ecr-oidc.json) · [MIT License](LICENSE)
