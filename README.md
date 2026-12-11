# V4mp IA

Base full-stack funcional para evoluir a plataforma V4mp IA.

## Requisitos
- Node.js 20+
- PostgreSQL 15+
- Um endpoint de IA compatível com a API de chat da OpenAI (o FreeLLMAPI precisa expor/configurar uma interface compatível).

## Deploy no Railway
O projeto inclui `Dockerfile` para executar frontend e API no mesmo serviço. Configure `DATABASE_URL`, `JWT_SECRET`, `LLM_BASE_URL` e, se necessário, `LLM_API_KEY`. O container executa `prisma db push` na inicialização e serve o frontend pela mesma origem da API.

## Instalação
1. Copie `.env.example` para `.env` e configure as variáveis.
2. Crie um banco PostgreSQL.
3. Execute:
   ```bash
   npm install
   npm run db:generate
   npm run db:migrate
   npm run dev
   ```
4. Frontend: http://localhost:5173
5. API: http://localhost:3001

O primeiro usuário cadastrado recebe papel `USER`. Para promover um administrador, atualize `role` para `ADMIN` no banco, depois de verificar a identidade da conta.

## Integração FreeLLMAPI
A documentação enviada menciona `FreeLLMAPI-0.16.71-win.zip`, mas esse ZIP não foi anexado nesta conversa. Portanto, esta implementação usa um adaptador configurável para endpoints compatíveis com OpenAI; não presume rotas, modelos ou capacidades específicas do FreeLLMAPI.

Configure:
- `LLM_BASE_URL`: URL base do serviço local/remoto.
- `LLM_API_KEY`: opcional, somente se o serviço exigir.
- `LLM_MODELS_PATH`: caminho da rota de listagem de modelos, padrão `/v1/models`.
- `LLM_CHAT_PATH`: caminho de chat, padrão `/v1/chat/completions`.

Se o FreeLLMAPI usar protocolo diferente, implemente/ajuste `server/src/llm/provider.ts` conforme a documentação real do ZIP.

## Segurança e limitações atuais
- Senhas com bcrypt, JWT em cookie HttpOnly, validação de entrada e CORS restrito.
- Não coloque chaves privadas no frontend.
- Upload local é para desenvolvimento. Para produção, substitua por armazenamento S3 compatível, URLs assinadas, antivírus e quotas.
- Preview de HTML usa iframe sandbox. Não execute projetos arbitrários no processo principal.
- O chat só usa modelos retornados pelo provedor configurado; sem provedor configurado, retorna erro explícito.
- Não existe promessa de uso ilimitado/gratuito: cotas e disponibilidade dependem do provedor.
- Recuperação/verificação de e-mail, OAuth, billing, observabilidade, antivírus, isolamento de execução e deploy precisam de serviços e configuração adicionais antes de produção.

## Scripts
- `npm run dev`: frontend + API
- `npm run build`: build frontend e backend
- `npm run db:generate`
- `npm run db:migrate`
