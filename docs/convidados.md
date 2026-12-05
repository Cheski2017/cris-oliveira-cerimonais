# Lista de convidados

O domínio principal atualmente é servido pelo GitHub Pages. Há também uma publicação na Cloudflare Pages em `https://cris-oliveira-cerimonais.pages.dev` e prévias Netlify ligadas ao repositório. A implementação mantém o domínio principal para a ficha e usa a publicação Cloudflare existente como API e painel, sem migrar o DNS do domínio principal.

Páginas novas:

- `/convidados/`: cadastro por convite/família, pessoas individualizadas e exportação XLSX.
- `/convidados/painel/`: no domínio principal, encaminha a Cris para o painel em `https://cris-oliveira-cerimonais.pages.dev/convidados/painel/`, onde a sessão administrativa funciona no mesmo domínio da API.
- `https://cris-oliveira-cerimonais.pages.dev/api/convidados/*`: API atendida pelo `_worker.js` existente, sem mudar `/auth` e `/callback`.

Os endereços públicos estão em `convidados/settings.mjs`. Localhost usa a própria origem para permitir testes locais. A API permite CORS somente para o domínio principal, sua versão www e a própria origem. A cliente usa sua chave Bearer sem cookies; a sessão administrativa fica no domínio Cloudflare. `CONVIDADOS_ALLOWED_ORIGINS` aceita origens adicionais exatas, separadas por vírgula, se uma prévia precisar acessar um banco de teste.

## Ativação na Cloudflare Pages

1. Criar um banco D1 exclusivo para estas listas.
2. Executar `convidados/schema.sql` no banco.
3. No projeto Pages existente, adicionar o binding D1 `CONVIDADOS_DB` apontando para esse banco. Configure produção e preview separadamente, se ambos forem usados.
4. Adicionar o secret `CONVIDADOS_ADMIN_PASSWORD`, com uma senha aleatória de pelo menos 16 caracteres. Não colocar a senha no repositório. Essa senha será usada pela Cris em `/convidados/painel/`.
5. Publicar a versão do repositório no GitHub Pages (para a ficha no domínio principal) e no projeto Cloudflare Pages existente (para a API e o painel). A Cloudflare usa `_worker.js` em modo avançado; imports locais são empacotados pelo Pages. Não criar um projeto Sites ou alterar o DNS do domínio principal.
6. Confirmar que `https://cris-oliveira-cerimonais.pages.dev/api/convidados/health` responde `{"available":true}`. Essa resposta verifica os bindings; o login e a criação de um evento verificam também as tabelas.
7. Entrar no painel, criar um evento de teste e abrir o link da cliente em outra sessão. Salvar rascunho, finalizar, baixar pelo painel e testar a importação no Assessoria VIP antes do uso real.

Sem banco e secret, o cadastro genérico continua permitindo rascunho neste navegador, cópia de segurança e XLSX; o salvamento compartilhado e o painel retornam indisponibilidade explícita. Dados de convidados nunca são gravados em arquivos públicos ou no GitHub.

## Funcionamento

A Cris cria um evento. A API gera um segredo aleatório de 256 bits; apenas seu hash fica no banco. O link usa o domínio principal e contém a chave no fragmento `#chave=...`, que não é enviado como URL ao servidor. A cliente acessa e salva somente aquele evento. O painel exige uma sessão HttpOnly com assinatura HMAC, expiração de oito horas e cookie SameSite=Strict. Há limitação de tentativas de login por endereço de origem. As alterações exigem uma origem explicitamente permitida.

A chave permite consultar e editar a lista: envie o link somente à responsável. O painel não exibe a chave antiga. Gerar outro link revoga o anterior, mantendo os dados. A troca da senha administrativa encerra sessões existentes; os links das clientes permanecem válidos.

Cada salvamento usa uma revisão. Se duas janelas alterarem a mesma lista, a segunda gravação recebe conflito em vez de apagar a primeira. A cliente pode guardar sua cópia, abrir a versão atual e restaurar a cópia conscientemente. Alterações durante uma requisição continuam sinalizadas como não enviadas.

O navegador guarda um rascunho separado por evento, inclusive um convite em edição. A cópia de segurança permite mover o trabalho para outro navegador. Salvar rascunho para a Cris é uma ação explícita; finalizar exige os campos obrigatórios e marca a lista como enviada. Uma lista finalizada pode ser editada e enviada de novo.

## Modelo XLSX

O exportador mantém o título `PLANILHA DE CONVIDADOS (2.0)`, as 11 colunas e os nomes das abas do modelo fornecido. Dados começam na linha 3. Cada pessoa ocupa uma linha; nome do convite e dados de contato aparecem apenas na primeira pessoa daquele convite. DDI e telefone são texto para preservar os dígitos. Faixa etária, pagamento, gênero, situação e mesa ficam vazios quando não informados. Há aba auxiliar oculta e listas de validação. Os exemplos do template não são exportados.

Nomes e observações são strings literais no XLSX, inclusive quando começam com `=`. Não são criadas fórmulas a partir da entrada da cliente. O ZIP/XLSX é produzido localmente, sem serviços externos ou bibliotecas carregadas por CDN. O formato foi conferido contra o arquivo modelo; a compatibilidade final depende de uma importação no aplicativo.

## Verificação local

`node --test tests/convidados.test.mjs` executa validação, exportação e a API com SQLite em memória (Node com `node:sqlite`). Os testes não acessam dados de clientes nem serviços de produção.

Documentação de referência: [Pages em modo avançado](https://developers.cloudflare.com/pages/functions/advanced-mode/) e [bindings D1](https://developers.cloudflare.com/pages/functions/bindings/#d1-databases).
