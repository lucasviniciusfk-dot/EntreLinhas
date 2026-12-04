# Migração Entre Linhas — 2026-11-11

**Ainda não aprovada para cutover de produção.** O Supabase Auth/Google permanece ativo.

## Base verificada

- PR #4 aberto, head inicial `a49da07`, sobre `main c1dd361`.
- Actions run `43037087094` falhou em `Apply guarded profile bridge`: `Profile function boundary not found; aborting.` Nenhuma alteração no HTML foi feita pelo workflow.
- Causa: o script procurava os caracteres literais `\\n` em vez da quebra de linha e ignorava CRLF.
- Os oito commits recentes de main continuam ancestrais desta branch. Sem rebase nem force push.
- Worker publicado recuperado e versionado em `worker.mjs`, com schema e índices capturados. Não se presumiu que o código estivesse no repositório.
- Endereço confirmado por HTTP: `https://entrelinhas-api-staging.lucasviniciusfk.workers.dev`. Os clientes anteriores omitiam o segundo `f`.

## Perfil implementado

- Login/bootstrap e edição real `saveProfileV166` ligados ao cliente de API.
- O canário usa `index.html?cf_profile=1`. A entrada normal mantém Supabase durante a validação com Google.
- Um escritor por conta/página. A leitura inicial pode escolher Supabase se D1 estiver indisponível; após confirmar Cloudflare, erros não provocam escrita no Supabase.
- PATCH envia apenas campos editáveis. Não atualiza XP, pontos, IDs ou papel administrativo.
- Backend valida identidade pelo Supabase Auth, moldura desbloqueada, propriedade do avatar e campos parciais. Bootstrap não concede administração a partir de metadata.
- Foto nova: upload privado R2, referência estável em D1 e Blob URL apenas para exibição autenticada.
- Campos vazios e booleanos false preservados; interface atualizada após resposta confirmada.
- Não se cria uma nova conquista ao selecionar uma moldura.

## Validação

- Testes de integração com Miniflare/workerd, D1 e R2 locais; autenticação externa é substituída explicitamente nos testes.
- Testes de cliente cobrem fonte única, falha ambígua, fallback inicial, identidade e normalização.
- Os 264 scripts inline são compilados para verificar sintaxe.
- Google real e gravação autenticada no Worker remoto ainda dependem de execução com a conta do usuário no navegador. Não foram simulados como testes remotos.

## Bloqueios de cutover

- Vários domínios e rotinas de sincronização ainda usam Supabase Data API/Storage.
- Fontes antigas de perfil em outros sincronizadores e telas sociais ainda exigem revisão antes de ativar Cloudflare globalmente.
- Comparação integral de dados e arquivos deve terminar e as diferenças devem ser reconciliadas com backup.
- Push continua dependente do webhook/Edge Function Supabase; mover leitura de notificações não comprova entrega de push.
- Nenhuma tabela, usuário, histórico, arquivo existente ou dado extra do R2 foi apagado.

## Etapas adicionais executadas

| Etapa | Arquivos principais | Commits | Validação |
|---|---|---|---|
| Base implantada versionada | worker.mjs, schema.staging.sql, indexes.staging.sql | 20ed86d | fonte do Worker e bindings conferidos |
| Perfil real | index.html, entrelinhas-profile-data.js, domains/profile.mjs | edcc05c | leitura, PATCH parcial, identidade, campos vazios, fallback único |
| Chat canário | index.html, domains/chat.mjs | c9f2eba | reenvios concorrentes, resposta, reação, edição e remoção lógica |
| Notificações canário | index.html, worker.mjs | 0229445 | leitura, paginação, estado individual e concorrência |
| Recompensas | worker.mjs, tests/rewards.test.mjs | 9762688 | cálculo no servidor; pagamentos únicos sob concorrência |
| Arquivos | worker.mjs, domains/profile.mjs | e39df9f, 75aa7a0 | referências protegidas, limpeza idempotente, disputa entre vincular e excluir |
| Clube | worker.mjs, tests/club.test.mjs | e3ff229 | aprovação real no D1 local, ID da leitura, recompensa já paga, booleanos JSON SQLite |
| Snapshot completo | domains/snapshots.mjs, migrations/0001_snapshot_archives.sql | c3f052a | SHA-256 remoto, dono correto e detecção de corrupção |

### Testes e implantação

- 28 testes automatizados aprovados com D1/R2 locais no runtime workerd, além de compilação dos 264 scripts inline e do teste de navegador. O serviço de autenticação é substituído apenas nesses testes locais.
- npm audit: zero vulnerabilidades após fixar as dependências e overrides.
- Worker de staging publicado; versão `a5a076e7-8c03-43fe-8408-5a1cedf5f85d`. D1/R2/Auth bindings preservados, logs e traces habilitados e query strings ocultadas dos logs.
- Verificação HTTP remota: health 200; APIs de perfil/chat/notificações/snapshot sem token respondem 401; CORS do preview confirma origem e If-Match. Isso não substitui uma sessão Google real.
- Página `cloudflare-validation.html` executa o teste real com a própria conta Google, restaura a biografia com controle de versão, verifica bytes de uma imagem sintética, testa reenvio de chat e faz consultas autenticadas. Relatório baixável não contém tokens.

### Integridade e alterações de dados

- 48 tabelas públicas examinadas por chave/conteúdo ou checksum normalizado: 40 correspondem, sete ainda têm diferenças e uma possui preservação complementar no R2. Comparações de JSON por hash registram a possibilidade de diferenças de serialização numérica; esses casos não foram declarados equivalentes.
- As sete tabelas ainda diferentes são admin_logs, app_configuracoes, livros_pessoais, ranking_snapshots, entrel_app_snapshot_v257, entrel_app_snapshot_v260 e entrel_user_library_snapshot_v259.
- O snapshot inválido de 8.000.000 caracteres foi preservado integralmente no R2: 8.849.397 bytes, nove partes e manifesto, SHA-256 igual ao original. Três das outras 16 linhas da tabela ainda têm diferenças de checksum. A linha antiga não foi substituída.
- 1.089 arquivos ativos encontrados no R2 com tamanhos iguais aos metadados; 85 objetos extras anteriores preservados. O arquivo de preservação adicionou nove objetos de partes e um manifesto. A comparação de tamanho não é uma comparação byte a byte de todos os arquivos.
- Oito logs e três metas diárias ausentes foram copiados para staging com backup local privado, IDs preservados e sem sobrescrever registros. As 11 linhas foram consultadas novamente e coincidem com o backup.
- Supabase de produção e suas 13 contas Auth não foram alterados. O aplicativo ativo pode produzir novos deltas; não houve congelamento para cutover.

### Domínios ainda pendentes

| Domínio | Situação real |
|---|---|
| Perfis | edição própria em canário; listagem social, avatares de terceiros e outros sincronizadores ainda precisam de paridade |
| Configurações | preferências e escopos pessoais/globais implementados em canário; migration aplicada ao staging; demais chaves continuam com operações específicas |
| Biblioteca e leituras | CRUD pessoal, progresso e pedido de conclusão integrados em canário; migration de identidades aplicada ao staging; leitura/escrita EPUB e migração de arquivos legados ainda pendentes |
| Metas/progresso | gravação diária idempotente por livro/dia, metas canônicas semanais/mensais e leitura do progresso/recompensas no canário; outras rotinas de desafios e calendário ainda exigem revisão |
| Desafios/medalhas/molduras | catálogo/editor e solicitação de validação com comprovante e revisão administrativa em canários; progresso automático ainda Supabase; seleção própria e reconciliação de medalhas/molduras validadas em canário |
| Clube | álbuns/fotos do encontro em canário opt-in (`cf_albums=1`) com D1/R2 privado; mural em `cf_mural=1`; ciclo de livro único, participação/progresso, pedido de conclusão e ações administrativas de concluir/desfazer, presença, inclusão, remoção, correção de progresso, edição de encontro e metadados do livro/ciclo em `cf_club_cycle=1` (ações administrativas exigem `cf_admin=1`); mudar páginas/data de início é bloqueado após progresso; modo livre, confirmação de outras reuniões, reconciliação de duplicidades, encerramento/histórico e uploads de capa/EPUB ainda pendentes |
| Chat | operações normais integradas; editor administrativo de cards fixados e demais wrappers legados pendentes |
| Notificações | leitura/lida/ocultação e composição administrativa em canário opt-in; push não está migrado |
| Administração | fila Cloudflare limitada à finalização de livros pessoais em canário; remoção de conta, ranking, logs e demais ações não migrados integralmente |
| Recompensas | metas e aprovação testadas localmente; reconciliação histórica e contratos restantes pendentes |
| Arquivos | avatar e arquivos privados próprios testados; novas capas pessoais podem vincular asset R2; migração dos três buckets e leitores legados pendente |

A varredura AST de 2026-11-11 encontrou 566 acessos estáticos a tabelas em 26 tabelas, 20 RPCs em 17 nomes, 13 operações Storage e 28 chamadas `fetch` (nenhuma com URL estática). Também registrou 312 chamadas dinâmicas `from`/`rpc`/`fetch`. O inventário está em `FRONTEND_INVENTORY_2026-11-11.json`; inclui funções antigas sobrescritas e caminhos de fallback, portanto não prova o que executa. Não houve substituição global de `from`/`rpc`/`fetch`.

## Continuação local — configurações, biblioteca e conquistas

Foram concluídos localmente novos contratos de backend e integração opt-in do frontend:

- Configurações: rotas autenticadas para preferências da própria conta e leitura/escrita por escopo; alterações globais exigem permissão administrativa e marcadores de recompensa permanecem exclusivos do servidor. A migration `0002_scoped_settings.sql` cria armazenamento com escopo e importa as configurações legadas sem sobrescrever chaves irmãs.
- Biblioteca/leitura: rotas para listar, criar, editar, remover logicamente e sincronizar progresso preservando IDs; validação de identidade, proteção contra regressão de progresso antigo, prevenção de livros duplicados e solicitação idempotente de finalização sem conceder recompensa antes da aprovação. A migration `0003_library_identities.sql` adiciona a chave de deduplicação. Assets privados ficam vinculados ao livro e não são removidos enquanto referenciados.
- Conquistas: `POST /api/v1/me/awards/reconcile` calcula medalhas e molduras a partir de evidência no D1, é idempotente e não altera XP nem pontos. O corpo da requisição não escolhe usuário nem prêmios.
- Frontend: `index.html` carrega o adaptador opt-in. `cf_settings=1` e `cf_library=1` encaminham os fluxos cobertos ao Cloudflare; `cf_admin=1` limita a fila e a revisão às finalizações pessoais originadas no canário; `cf_challenges=1` encaminha o catálogo e a edição das definições de desafios. O caminho padrão permanece no Supabase. A reconciliação manual de conquistas é exposta apenas com `cf_awards=1`.

Validação local: **37 testes aprovados**, incluindo D1/R2 em workerd, e `npm run check` compilou os 264 scripts inline e módulos do navegador; `git diff --check` passou. Esses resultados não substituem autenticação Google real nem execução contra o staging remoto.

**Estado da publicação atualizado em 2026-11-11:** a conexão Cloudflare foi reautenticada. As migrations `0002_scoped_settings.sql`, `0003_library_identities.sql` e `0004_daily_book_progress.sql` foram aplicadas ao D1 `entrelinhas-staging`; o Worker `entrelinhas-api-staging` está na versão 23 com 100% do tráfego de staging. A versão 22 `c71c13e3-52c3-452f-a368-bd431b5ad006` permanece disponível para rollback de código. Produção não foi alterada. O teste real Google, a reconciliação das diferenças de dados e os domínios ainda legados continuam pendentes.

## Continuação local — metas e progresso diário/semanal/mensal

- A leitura das metas globais canônicas semanais e mensais usa o Worker quando `cf_settings=1`; gravações globais seguem restritas a administradores e são relidas antes de atualizar a interface.
- A migration `0004_daily_book_progress.sql` cria o controle diário por usuário, livro e data. O Worker calcula deltas de página a partir de livros próprios, impede dupla contagem em reenvios e sincroniza o total diário em D1.
- Com `cf_library=1`, os escritores legados de leitura diária não gravam no Supabase. A recompensa diária é pedida apenas após a conclusão confirmada no servidor e continua idempotente.
- O progresso semanal e mensal pode ser consultado no Worker. Meta semanal alterada durante a semana usa o mesmo início efetivo na tela e na validação da recompensa; uma alteração no meio da semana não conta páginas anteriores para alcançar o novo alvo.
- No modo normal, os parâmetros do canário permanecem desligados e Supabase continua ativo. Nenhuma alteração foi aplicada à produção.

Validação local acumulada nesta continuação: **42 testes aprovados** com D1/R2 em workerd; `npm run check` compilou os 264 scripts inline e módulos Cloudflare; `git diff --check` passou. Os testes não substituem sessão Google real nem validação no D1/R2 remoto.

**Pendências externas e de cobertura:** executar a página de validação com a sessão Google real; comparar/reconciliar as diferenças de dados já listadas; migrar os leitores e escritores ainda legados nos demais domínios. Supabase Auth segue ligado. Não houve mudança em produção.

## Continuação local — catálogo e editor administrativo de desafios

- `GET /api/v1/challenges` retorna desafios ativos para membros, desafios inativos apenas para administradores e progresso individual da conta autenticada.
- `POST`, `PUT` e `DELETE` permitem que apenas administradores criem, editem campos validados e removam logicamente definições no D1. IDs e histórico não são apagados.
- Com `cf_challenges=1`, o catálogo e o editor administrativo usam o Worker. O caminho padrão permanece no Supabase.
- O progresso/conclusão automática, solicitação de validação, upload de comprovante e aprovação/recompensa de desafios ainda usam Supabase. Portanto, este canário cobre definições, não o domínio inteiro, e não pode ser tratado como paridade completa.
- Os testes de rota cobrem listagem por papel, isolamento do progresso, criação/edição, validação, remoção lógica e a recusa de gravações por membro. O total validado nesta continuação é 42 testes.

## Publicação real em staging — 2026-11-11

- Cloudflare reautenticado para a conta EntreLinhas. D1 confirmado pelo nome `entrelinhas-staging` e pelo ID registrado em `STAGING_DEPLOYMENT_2026-11-11.json`.
- Migrations `0002`, `0003` e `0004` aplicadas com sucesso via API D1. `scoped_settings` importou 11 linhas; `library_identities`, `daily_goal_progress_days` e `daily_book_progress` foram criadas sem apagar linhas existentes.
- Worker atualizado com o canário de álbuns/fotos e a correção da resposta da recompensa diária, a partir da branch `migration/profile-cloudflare-shadow-write` (commit `6f6720616c60e9130e30bc3a90e43bd568c5dda6`), versão `eec8d7aa-31b6-4ed6-8f04-3516cd7e7a7c`, deployment `a5bb7d8e-433a-44c1-9a15-e6ec3aa587a0`, tráfego 100% no Worker de staging. Bindings D1, R2 e Supabase Auth foram preservados. A versão imediatamente anterior `c71c13e3-52c3-452f-a368-bd431b5ad006` é o rollback de código.
- Verificação remota após a publicação: `/health` retornou 200; `/api/v1/challenges`, `/api/v1/settings/global/meta_semanal`, `/api/v1/progress/weekly`, `/api/v1/club/albums` e `/api/v1/rewards/daily-epub` retornaram 401 sem token. A publicação só alterou código; as migrations e os registros D1 não foram escritos nesta etapa.
- O teste Google autenticado continua pendente. A automação do navegador não conseguiu identificar a URL atual com confiança suficiente e foi interrompida; nenhum login foi automatizado. A página `cloudflare-validation.html` pode ser executada manualmente pelo usuário.
- Nenhum deploy/cutover de produção ocorreu.

### Reversão

A entrada normal index.html mantém Supabase como fonte até validação. O canário pode ser desativado removendo seus parâmetros/entrada. Para o código remoto de staging, reimplantar a versão `c71c13e3-52c3-452f-a368-bd431b5ad006`; reverter código não reverte as migrations aditivas. A versão `ee1b9159-484c-4ed4-bce5-53bef863f9da` é a base anterior aos canários recentes, `a5a076e7-8c03-43fe-8408-5a1cedf5f85d` é a base anterior aos canários de domínio, e `febf2e0f-6fe3-4163-ab6a-0c73c48236d6` é a base anterior ao trabalho de migração. Não apagar o snapshot preservado, seus manifestos nem os históricos adicionados.

## Continuação local — álbuns e fotos do Clube

- `cf_albums=1` encaminha a leitura da galeria, criação/edição, tranca/destranca, remoção lógica de álbuns e adição/remoção de fotos ao Worker. Sem o parâmetro, a entrada padrão permanece no Supabase.
- As novas fotos usam upload autenticado para R2 privado e vínculo no D1. A leitura da galeria baixa cada objeto pela rota autenticada do Worker; o bucket R2 não é exposto diretamente ao navegador.
- Membros podem vincular seus próprios uploads apenas a álbuns ativos e destrancados, e podem remover suas próprias fotos enquanto o álbum estiver aberto. Administração mantém controle de fotos em álbuns trancados. Reenvio concorrente do mesmo arquivo no mesmo álbum não cria duas linhas.
- Criação/edição agora preserva separadamente a capa do álbum e a capa do livro (`capa_url` e `livro_capa_url`). Os uploads de capa continuam no fluxo existente; os buckets antigos e demais domínios do Clube não foram migrados por este incremento.
- Testes locais cobrem papéis, uploads R2, leitura autenticada, idempotência concorrente, tranca, exclusão segura e o cliente de galeria autenticado. Resultado acumulado: **44 testes aprovados**, além de `npm run check` (264 scripts/módulos) e auditoria AST atualizada. A validação Google remota continua pendente.

### Implantação do canário em staging

- A versão 23 `eec8d7aa-31b6-4ed6-8f04-3516cd7e7a7c` foi publicada em `2026-11-11T19:32:29.571820Z` e recebe 100% do tráfego de staging. O deployment é `a5bb7d8e-433a-44c1-9a15-e6ec3aa587a0`; a versão 22 `c71c13e3-52c3-452f-a368-bd431b5ad006` está disponível para rollback.
- O upload incluiu os 11 módulos atuais do Worker, preservou bindings, compatibilidade, logs e traces, e aplicou as alterações dos commits `4edc7c2` e `6f67206` descritas em `STAGING_DEPLOYMENT_2026-11-11.json`.
- A resposta da recompensa diária agora marca `applied=true` somente para a requisição cujo UPDATE de saldo alterou uma linha. O teste concorrente passou cinco vezes consecutivas e a suíte completa passou 44/44.
- Após a publicação, `/health` retornou 200; as rotas de desafios, configurações globais, progresso semanal, álbuns e recompensa diária sem token retornaram 401. Nenhuma migration nem dado foi alterado pelo deploy.
- GitHub Actions run `43087977901` e os dois deploy previews da PR #4 concluíram com sucesso. O teste com sessão Google permanece pendente.

## Publicação real do Mural em staging — 2026-11-11

- O commit `c7fb3ac2888bc84ce14d8c97bc898ba9adfd39c7` passou no GitHub Actions run `43092079248` e nos dois previews Netlify.
- O Worker `entrelinhas-api-staging` recebeu a versão 24 `60ac675e-e4d1-4fac-af8a-ba28b1897835`, deployment `77daf7d3-b577-45ab-a4e7-4451e1ad8df8`, com 100% do tráfego de staging. Rollback de código: versão 23 `eec8d7aa-31b6-4ed6-8f04-3516cd7e7a7c`; versão 22 `c71c13e3-52c3-452f-a368-bd431b5ad006` continua no histórico.
- O upload preservou os 11 módulos, bindings D1/R2/Supabase Auth, compatibilidade, logs e traces. A fonte reconstruída do Worker bateu byte a byte em SHA-256 com `cloudflare/worker.mjs` do commit.
- As tabelas `clube_mural` e `clube_mural_reacoes` já existiam em D1 com o esquema esperado; não foi aplicada migration nem alterada linha durante o deploy.
- Verificação HTTP remota após o deploy: `/health` 200 com D1/R2/Auth prontos; `/api/v1/club/mural` e `/api/v1/club/albums` retornaram 401 sem token e CORS aceitou a origem do preview.
- `cf_mural=1` cobre publicações administrativas, leitura por membros, fixação, edição, remoção lógica e reações. Ciclos, participação/progresso do livro atual e um caminho legado de administração do mural ainda não migraram.
- A suíte local deste commit havia passado 46/46 e `npm run check` compilou 264 scripts/módulos. A sessão Google real continua aguardando a validação manual na página de staging. Nenhum deploy ou cutover de produção ocorreu.

## Publicação de solicitações de desafio em staging — 2026-11-28

- O commit `e97f972c7be47d34d052c067780f677bce598abc` adiciona ao Worker as solicitações de validação de desafio, consulta da fila administrativa e aprovação/rejeição com comprovante privado em R2, auditoria e recompensa idempotente. O frontend usa esse fluxo apenas com `cf_challenges=1`; o progresso automático continua no Supabase.
- O Worker `entrelinhas-api-staging` recebeu a versão 25 `c1f57051-4c46-4f9a-a84a-bb5ce80b7d57`, deployment `16097246-3a71-4412-95a3-a749a286f419`, 100% do tráfego de staging. A versão 24 `60ac675e-e4d1-4fac-af8a-ba28b1897835` é o rollback de código.
- Os 11 módulos foram publicados a partir do commit acima. Bindings D1, R2 e Supabase Auth, compatibilidade `2026-11-09`, observabilidade, logs e traces foram preservados. A publicação não aplicou migrations, não alterou linhas D1 e não tocou a produção.
- Verificação HTTP remota: `/health` 200; catálogo de desafios e fila administrativa sem sessão 401; preflight CORS do preview 204 com origem permitida.
- Validação local atual: `npm test` 48/48 e `npm run check` 264 módulos. Os dois previews Netlify estão prontos. O GitHub Actions run `43097962263` do commit funcional `e97f972` foi cancelado antes de iniciar jobs; o run `46205652725` do commit documental `f5157c1` concluiu com sucesso e executou `npm ci`, `npm run check` e `npm test`.
- O usuário informou que a validação Google na versão 25 deu certo. O navegador isolado usado para deixar a página pronta permaneceu sem sessão e nenhum relatório JSON foi capturado; por isso o resultado é registrado como relato do usuário, não como evidência independente neste ambiente.
- Permanecem as sete divergências de dados descritas acima, a verificação byte a byte dos arquivos e os fluxos ainda legados listados na matriz. PR #4 permanece draft; não houve cutover de produção.


## Reconciliação adicional de staging — 2026-11-28

Esta seção atualiza os números do levantamento de 2026-11-11. A origem Supabase continua ativa; a contagem é uma fotografia do horário da verificação, não um congelamento para cutover.

- As **48 tabelas públicas** têm contagem igual no staging: **9.734 linhas** em cada lado. O D1 contém ainda sete tabelas aditivas de suporte.
- Foram sincronizadas em D1, sem sobrescrever chaves existentes, 22 linhas de perfil e relações, 328 linhas ausentes distribuídas em nove tabelas e uma linha de log que apareceu durante a reconciliação. Os 329 registros novos foram conferidos contra a origem; os 328 registros estão descritos em `INTEGRITY_2026-11-28.json`.
- Dois registros mais recentes de `app_configuracoes` foram atualizados com condição sobre o estado antigo; a comparação canônica das 21 linhas ficou exata.
- Em `livros_pessoais`, 26 linhas tinham timestamp mais novo na origem. Foram atualizados somente `atualizado_em`, `dados` e `progresso`, com backup e condição sobre os valores antigos. Os campos divergentes ficaram iguais nas 189 linhas; a capa de 3.654.546 caracteres foi inserida em blocos e comparada integralmente.
- Em `ranking_snapshots`, 20 linhas mais novas foram atualizadas com backup e condição sobre os valores anteriores. A verificação completa das 1.777 linhas encontrou zero divergências.
- Um detalhe de `admin_logs` que estava truncado como prefixo foi completado a partir da origem, após backup; um novo log encontrado na varredura final também foi inserido. A contagem atual ficou 5.239 e o campo `detalhe` bate nas 5.239 linhas.

### Reconciliação de snapshots — 2026-11-28

- `entrel_app_snapshot_v257` e `entrel_app_snapshot_v260` agora correspondem canonicamente à origem. As duas versões antigas do D1 foram preservadas no R2 privado e verificadas por hash.
- `entrel_user_library_snapshot_v259` tem 12 linhas em cada lado. Onze snapshots agora correspondem canonicamente; quatro linhas mais recentes da origem foram atualizadas em D1 com guarda otimista e backup. O snapshot restante tem 4.687.651 caracteres e foi preservado em 45 partes privadas do R2, com download restrito ao usuário autenticado em `GET /api/v1/me/snapshots/library-v259`. As cinco versões anteriores do D1 foram preservadas em R2.
- `entrel_user_snapshot_v260` tem 18 linhas em cada lado. As 16 linhas abaixo do limite de linha do D1 agora correspondem canonicamente; oito foram atualizadas com guarda otimista e backup. Os dois snapshots maiores, de 4.848.480 e 8.853.495 caracteres, foram preservados em 45 partes cada no R2, com exportação pelo endpoint existente `GET /api/v1/me/snapshots/v260`. As duas versões anteriores do D1 também foram preservadas no R2; a linha legada de 8 MB não foi substituída.
- O limite documentado do D1 para string/BLOB/linha é 2.000.000 bytes, por isso os dois snapshots grandes permanecem no R2 e no contrato autenticado de exportação. [Limites oficiais do D1](https://developers.cloudflare.com/d1/platform/limits/).
- As cópias locais desta reconciliação estão em `.migration-private/`, ignoradas pelo Git. Os objetos R2 são privados, cada parte foi lida de volta e comparada por SHA-256, e os manifestos estão indexados com o dono correto.

### Itens que ainda faltam antes do cutover

- A comparação byte a byte de 1.089 objetos R2 ativos continua incompleta; o levantamento atual só confirmou tamanho.
- Ciclos do clube, participação e progresso do livro atual, wrappers administrativos, push, arquivos EPUB/legados e outros fluxos ainda dependem do Supabase e precisam de migração funcional e validação.
- A origem Supabase continua ativa, então as contagens são fotografias de cada verificação. Nenhuma gravação foi feita no Supabase ou em produção.

O usuário relatou que o teste Google real na versão 25 passou; não há artefato independente do resultado. **A migração ainda não está pronta para cutover; a PR #4 permanece draft.**

## Publicação da exportação de snapshots grandes em staging — 2026-11-28

- O commit `b9023c878287ad7b37457af5b8e09e08ad716557` adiciona a rota autenticada `GET /api/v1/me/snapshots/library-v259`; ela consulta o índice pelo ID validado do usuário, verifica manifesto, cada parte e o hash completo antes de exportar.
- O Worker `entrelinhas-api-staging` recebeu a versão 26 `7ac38966-ad7c-47be-92b5-280fcb01201d`, deployment `04c0e6e5-49e0-4901-8e05-3926affb8567`, com 100% do tráfego de staging. A versão 25 `c1f57051-4c46-4f9a-a84a-bb5ce80b7d57` é o rollback de código.
- Os 11 módulos foram enviados a partir do commit da PR. Os bindings D1/R2/Supabase Auth, compatibilidade `2026-11-09`, logs e traces permaneceram. `/health` retornou 200; as duas rotas de snapshot sem sessão retornaram 401.
- `npm test` passou 51/51; `npm run check` analisou 264 scripts/módulos. GitHub Actions run `46215157891` passou em `npm ci`, `npm run check` e `npm test`; os dois previews Netlify para o head `b9023c8` passaram.
- O usuário informou que o teste Google e os fluxos de arquivo na versão 25 deram certo. Não houve relatório exportado, e não recebemos uma sessão de teste para a nova rota de snapshot.
- O deploy alterou apenas código de staging; não aplicou migrations nem alterou dados durante a publicação. A reconciliação de dados e os três índices de arquivo foram registrados acima. Supabase e produção não foram alterados.

A PR #4 permanece draft. O cutover depende da comparação byte a byte dos 1.089 objetos R2 ativos e da migração/validação dos fluxos ainda legados descritos na matriz.

## Re-sincronização de snapshots globais — 2026-11-28 (UTC 2026-11-29)

- A origem Supabase atualizou novamente os registros `global` de `entrel_app_snapshot_v257` e `entrel_app_snapshot_v260` enquanto a reconciliação estava em andamento.
- Antes de atualizar o staging, os dois valores atuais do D1 foram salvos em `.migration-private/` e em objetos privados do R2; as cópias do R2 foram baixadas de volta e verificadas por SHA-256.
- As duas linhas do D1 foram atualizadas com condição sobre o estado anterior e o `updated_at` da origem. A verificação posterior comparou os bytes completos por SHA-256: ambos iguais; o timestamp gravado foi `2026-11-29T02:18:30.012381Z`.
- Apenas D1/R2 de staging foram alterados. A origem Supabase e a produção não receberam gravações.
- O usuário relatou que Google e arquivos passaram na versão 25. Esse resultado é registrado como relato; falta validar com a sessão real a rota `library-v259` publicada na versão 26.

## Inventário atual de arquivos — 2026-12-04

- A leitura de staging encontrou 1.089 referências ativas em `file_assets`; todas têm objeto em R2 e os 1.089 tamanhos conferem. O bucket privado contém 1.343 objetos no total, incluindo material de preservação; nenhum objeto foi modificado nesta checagem.
- A consulta somente de leitura ao projeto Supabase encontrou os buckets `capas` (público) e `epubs` (privado), mas zero registros em `storage.objects` nos dois. Portanto, não há inventário/cópia de origem disponível nessa tabela para comparar os bytes dos 1.089 objetos ativos com o R2.
- A contagem zero não prova que os arquivos correspondentes estejam preservados nem permite classificá-los como órfãos. Antes de qualquer limpeza ou de declarar igualdade integral, é necessário localizar uma origem/backup verificável ou confirmar que os objetos Supabase foram migrados anteriormente.
- Essa checagem não alterou Supabase, D1, R2 ou produção. O teste autenticado da nova exportação continua pendente na sessão do usuário.

## Continuação — leitura e progresso do ciclo do Clube — 2026-12-04

- A leitura do Livro do Clube pela API autenticada usa D1; a consulta somente de leitura encontrou `RECURSÃO`, 320 páginas, recompensa de 350 XP/350 Estrelinhas e os mesmos campos e timestamps no Supabase e no D1 (`atualizado_em=2026-10-27 02:33:07.278+00`). Nenhum ajuste do livro foi necessário.
- O ciclo global `clube_ciclo_flexivel_v434` estava mais novo na origem Supabase que nas duas cópias D1. A cópia antiga de `app_configuracoes` e `scoped_settings` foi preservada no R2 privado em `migration-preservation/clube-ciclo-v434/20261204141655433-before-sync.json`; o download de volta bateu em 491.203 bytes e SHA-256 `789879e95bd37df973446761bc6fa456257383e0b68caac34bf28c3981d8ee87`. As duas linhas de staging foram atualizadas sob condição sobre o estado anterior. A leitura posterior é idêntica à origem (378.239 bytes, SHA-256 `c143852470eda8e1a08d8a10a0d42c928c95dba0992be11f263d39ba87e2e2ca`), com seis participantes ativos e quatro ciclos no histórico. A origem Supabase permaneceu somente leitura.
- O Worker agora oferece consulta autenticada dos participantes e gravação de progresso apenas para o usuário da sessão; a migração de uma participação legada é restrita a usuários que já constam no ciclo. O pedido de conclusão e sua fila/revisão administrativa usam D1 e a recompensa existente, idempotente. As leituras escolhem o espelho de configuração mais recente em vez de deixar `scoped_settings` atrasado substituir a configuração canônica.
- Com `cf_club_cycle=1`, a tela lê ciclo, livro e progresso pelo Worker. A sincronização opcional com Minha Leitura exige também `cf_library=1`. A finalização pessoal pede aprovação em vez de pagar ou marcar o ciclo diretamente. A conclusão/desfazer, presença e remoção administrativa têm rotas próprias no canário; edição do livro/ciclo, ciclo livre, gestão administrativa de progresso, confirmação de outras reuniões, reconciliação de duplicidades e encerramento continuam bloqueados. A remoção foi publicada na v30. O caminho padrão continua com o Supabase/Auth.
- Validação local desta continuação: `npm test` **53/53**, `npm run check` compilou **264 scripts/módulos**, e `git diff --check` passou. Isso não substitui o login Google nem a execução autenticada no staging remoto.
- A alteração do espelho foi feita apenas em D1 de staging e a versão anterior foi preservada em R2 privado. Nenhum dado da origem Supabase ou de produção foi escrito. O teste de usuário da versão 26 e a validação autenticada desta nova versão continuam pendentes; esta entrega não fecha a migração integral nem autoriza cutover.

### Publicação em staging — versão 27

- O commit `521025b7a5769e96111a8837a388d31b7b7bbc52` foi publicado no Worker `entrelinhas-api-staging` como versão 27 (`2e219da3-e9c5-485a-94a1-047697f80870`), deployment `f7c0def2-6731-4ef7-afdf-f73a7ebf512c`, em `2026-12-04T14:41:56.935567Z`, com 100% do tráfego de staging. A versão 26 (`7ac38966-ad7c-47be-92b5-280fcb01201d`) permanece como rollback.
- Os 12 módulos foram enviados do commit revisado. Os bindings D1, R2 e Supabase Auth, a compatibilidade `2026-11-09`, os logs, traces e redaction de query strings foram preservados. Nenhuma migration foi aplicada nem linha D1/R2 foi escrita durante o deploy; o único ajuste de dados desta continuação foi a sincronização do ciclo registrada acima.
- Verificação HTTP após o deploy: `/health` 200 com D1/R2/Auth prontos; participantes, pedido de finalização e fila administrativa sem sessão 401; preflight CORS do preview 204 com `Authorization` e `Content-Type` permitidos.
- GitHub Actions runs `47356039216` (push) e `47356053113` (pull request) passaram. Os dois previews Netlify para `521025b` também passaram. Testes locais: 53/53; `npm run check`: 264 scripts/módulos; `git diff --check` passou.
- A versão 27 ainda precisa do teste Google autenticado manual. O resultado relatado anteriormente para a versão 25 não valida esta versão nem substitui um relatório capturado. Produção continua inalterada e a PR #4 permanece draft.
- A página `cloudflare-validation.html` foi ampliada para consultar, depois do login, o livro atual, o ciclo ativo de livro único e os participantes no D1, conferindo título e páginas. Essa checagem do Clube é somente leitura; o relatório JSON da página é a evidência manual esperada para o preview atualizado.

## Continuação — conclusão administrativa do ciclo do Clube

- A ação administrativa de concluir/desfazer conclusão agora usa `POST /api/v1/admin/club/finish-participant` no canário, limitada ao ciclo ativo de livro único e a uma participação D1 daquele ciclo.
- A operação recebe uma ação explícita (`finish` ou `undo`), para reenvios não alternarem o estado acidentalmente. A recompensa mantém claim idempotente; desfazer conclusão não retira XP/Estrelinhas já concedidos.
- O painel administrativo de participantes pode ser aberto no canário para conclusão/desfazer. Edição de livro/ciclo, ciclo livre, confirmação de outras reuniões, correção/remoção de participantes e encerramento/histórico continuam bloqueados.
- Validação local: `npm test` **55/55**, `npm run check` compilou **264 scripts/módulos** e `git diff --check` passou. A implementação foi publicada na versão 28 de staging, registrada abaixo.
- A mudança está no branch da PR e no Worker de staging; o fluxo padrão permanece no Supabase/Auth e produção não foi alterada.

## Hardening de revisão concorrente de desafios — 2026-12-04

- O CI da PR encontrou que duas aprovações simultâneas podiam inserir uma notificação e um log administrativos duplicados quando as revisões recebiam o mesmo timestamp.
- A revisão agora grava um token único no registro em processamento e exige esse token em cada gravação derivada (claim, progresso, status, notificação e log). Reenvios sem o token vencedor não geram efeitos laterais.
- O teste de concorrência confere uma única recompensa, uma notificação e um log para a aprovação; a suíte local passou **55/55**, `npm run check` compilou **264 scripts/módulos** e `git diff --check` passou.
- A correção passou nos GitHub Actions do push (`47371166432`) e da PR (`47371185678`); os previews Netlify `imaginative-biscotti-5dfac8` e `entrelinhasoff` também passaram.

### Publicação em staging — versão 28

- O commit `d67f1577fc52ebc80566a4b3e343ccde2c2472d8` foi enviado como versão 28 (`5f285bc3-5e1e-40b7-a264-751dcfb32112`) do Worker `entrelinhas-api-staging`, deployment `e038addd-8acc-4e4e-a87a-52f9cf899fe0`, em `2026-12-04T16:09:36Z`, com 100% do tráfego do Worker de staging.
- Foram publicados os 12 módulos. Os bindings D1, R2 e Supabase Auth, a compatibilidade `2026-11-09` e as configurações de observabilidade, logs, traces e redaction foram preservados. O deployment atual pode ser revertido para a versão 27 (`2e219da3-e9c5-485a-94a1-047697f80870`).
- Smoke test remoto: `/health` retornou **200** com D1, R2 e Auth prontos; `GET /api/v1/club/participants` e `POST /api/v1/admin/club/finish-participant`, sem sessão, retornaram **401**. Nenhuma migration foi aplicada e nenhuma linha D1/R2 foi alterada pelo deploy ou pelo smoke test.
- A versão 28 ainda precisa do teste Google autenticado com relatório capturado. A publicação e os smoke tests não validam as gravações funcionais com a sessão real, não fecham os fluxos pendentes e não autorizam cutover de produção.

## Continuação — presença administrativa no ciclo do Clube

- O canário adiciona `POST /api/v1/admin/club/participants/presence`, restrito a administradores, participação D1 do ciclo ativo de livro único e valor booleano explícito. Repetições do mesmo estado são idempotentes; atualizações usam guarda sobre o espelho de configuração mais recente, preservando o espelho antigo sem sobrescrevê-lo.
- `entrelV434TogglePresence` usa o cliente autenticado do Worker quando `cf_club_cycle=1` e exige também `cf_admin=1`; o painel recarrega após confirmar a gravação. Os demais controles administrativos continuam bloqueados.
- A suíte local passou **57/57**; após o ajuste final da guarda de escopo, os testes direcionados do Clube/cliente passaram **16/16**. `npm run check` compilou **264 scripts/módulos** e `git diff --check` passou. GitHub Actions runs `47375352503` (push) e `47375365774` (PR) passaram; os dois previews Netlify do head `077a61d` passaram.
- O commit `077a61d81735d2359301ea836bb5c2f58eba50d0` foi publicado como Worker v29 (`1cdedc0e-5226-479d-b9ca-e356ddfa963b`), deployment `6a0d7934-ab85-4cdb-a5ed-1b931b024410`, em `2026-12-04T16:25:22Z`, com 100% do tráfego de staging. A v28 (`5f285bc3-5e1e-40b7-a264-751dcfb32112`) está preservada como rollback; os 12 módulos e bindings/configurações foram preservados.
- Smoke test da v29: `/health` **200** com D1/R2/Auth prontos; participantes, conclusão administrativa e presença administrativa sem sessão retornaram **401**. O deploy e o smoke test não aplicaram migrations nem alteraram linhas em D1/R2.
- A validação Google autenticada desta versão continua pendente. O teste HTTP sem sessão não substitui uma gravação real de presença pela sessão administrativa.

## Continuação — remoção administrativa de participante

- A v30 adiciona `POST /api/v1/admin/club/participants/remove`, restrito ao administrador, ciclo ativo de livro único e participação D1 única. A linha não é apagada: o `livro_id` é movido para uma chave `fora_atual_*`, e o ciclo registra o usuário em `removedUserIds`; progresso, recompensas, IDs e histórico da participação permanecem preservados.
- A atualização da configuração e o arquivamento lógico da linha usam uma transação D1 com guarda de concorrência. Repetições respondem como já removido; linhas duplicadas retornam conflito para reconciliação explícita.
- A confirmação do painel é ligada ao cliente autenticado em `cf_club_cycle=1` e exige `cf_admin=1`. A suíte completa passou **59/59**; testes direcionados do Clube/cliente passaram **18/18**; `npm run check` compilou **264 scripts/módulos** e `git diff --check` passou. GitHub Actions runs `47377413711` e `47377429277` passaram; os dois previews Netlify do head `d96d190` passaram.
- O commit `d96d190db85954b35b3558c823be98f223eaf507` foi publicado como Worker v30 (`c8bd352e-e4ce-4ccf-85b8-cfca8f085a6b`), deployment `96e42302-baaf-4752-8851-b5a50fbe1be4`, em `2026-12-04T16:35:37Z`, com 100% do tráfego de staging. A v29 (`1cdedc0e-5226-479d-b9ca-e356ddfa963b`) está preservada como rollback; os 12 módulos, bindings e configurações foram preservados.
- Smoke test da v30: `/health` **200** com D1/R2/Auth prontos; listagem de participantes e remoção sem sessão retornaram **401**. O deploy e o smoke test não aplicaram migrations nem alteraram linhas D1/R2.
- A gravação administrativa real com sessão Google na v30 ainda precisa ser validada no navegador; o smoke test sem sessão e os testes locais não substituem essa execução.

## Continuação — inclusão administrativa de participante

- A rota `POST /api/v1/admin/club/participants/add` agora permite que um administrador inclua uma conta D1 existente no ciclo ativo de livro único. Ela recusa outros ciclos, ciclos livres, contas removidas e registros inconsistentes ou duplicados.
- A inclusão atualiza o espelho canônico de configuração com comparação do valor/timestamp e cria a linha D1 em lote. A participação começa na página 0, sem progresso, conclusão ou recompensa; histórico e espelho antigo são preservados. Reenvios concorrentes convergem para uma única participação.
- O botão `entrelV434AdminAdd` no painel usa a API autenticada quando `cf_club_cycle=1` e `cf_admin=1`; o fluxo existente só é usado fora do canário.
- Testes direcionados do Clube e cliente: **20/20**. Suíte completa: **61/61**. `npm run check` analisou **264** scripts/módulos e `git diff --check` passou. GitHub Actions runs `47379554597` (push) e `47379566614` (PR) passaram; os dois previews Netlify do commit `67508d8` ficaram prontos.
- O commit `67508d81079dd7bc38d825de3535579843d6d48f` foi publicado como Worker v31 (`469a5dcf-7047-46b1-a6c4-4d4c857d30a1`), deployment `9640964d-e04f-4bf1-96a4-d3c24e64376e`, em `2026-12-04T16:51:53Z`, com 100% do tráfego de staging. Os 12 módulos, bindings D1/R2/Supabase Auth, compatibilidade `2026-11-09` e observabilidade foram preservados. A v30 (`c8bd352e-e4ce-4ccf-85b8-cfca8f085a6b`) está preservada como rollback.
- Smoke test da v31: `/health` **200** com D1/R2/Auth prontos; listagem de participantes e inclusão administrativa sem sessão retornaram **401**. O deploy e o smoke test não aplicaram migrations nem alteraram linhas D1/R2.
- A inclusão se limita ao canário do ciclo de livro único. A gravação administrativa real com sessão Google na v31 continua pendente.

## Continuação — entrada no ciclo e confirmação pessoal do encontro

- A rota autenticada `POST /api/v1/club/participants/join` permite autoinscrição no ciclo ativo de livro único. Configuração e D1 são gravados juntos sob guarda concorrente; progresso e recompensa começam em zero. Reenvios convergem para uma participação e dados inconsistentes ou participação removida exigem reconciliação.
- `joinClubMonthV163` usa essa rota no canário. A rota `POST /api/v1/club/participants/meeting-confirmation` permite que cada pessoa altere somente sua própria confirmação, usando um booleano explícito para que reenvios não invertam o estado.
- A confirmação compara o espelho canônico e preserva os outros dados do encontro, participantes e histórico. A primeira confirmação pode criar a participação em D1 junto à configuração; se a configuração e D1 divergirem, há conflito para reconciliação explícita.
- O prazo de confirmação do encontro também é verificado no Worker; uma chamada direta à API após o prazo recebe conflito, mesmo que ignore o botão ocultado na interface.
- Os botões de participação e confirmação usam o cliente autenticado e atualizam a tela com o resultado do Worker. O modo de leitura livre continua fora deste fluxo.
- Testes direcionados do Clube e cliente: **23/23**. Suíte completa: **64/64** em execução serial; os dois workflows GitHub do commit também passaram. `npm run check` analisou **264** scripts/módulos e `git diff --check` passou. Os previews Netlify dos projetos `entrelinhasoff` e `imaginative-biscotti-5dfac8` ficaram prontos.
- O commit `300d80588faf262deafb7da4d45554451fbd1947` foi publicado como Worker v32 (`e88461ac-8d34-4d29-a299-62edc9f738b7`), deployment `8867b06d-929f-4b37-abfe-d3d49e6fcc64`, em `2026-12-04T17:30:02Z`, com 100% do tráfego de staging. Os 12 módulos, bindings D1/R2/Supabase Auth, compatibilidade `2026-11-09` e observabilidade foram preservados; a v31 (`469a5dcf-7047-46b1-a6c4-4d4c857d30a1`) permanece disponível para rollback.
- Smoke da v32: `/health` **200** com D1/R2 prontos; autoinscrição e confirmação de encontro sem sessão retornaram **401**. Nenhuma migration ou linha de negócio em D1/R2 foi alterada; a tabela temporária de transporte foi removida.
- A validação autenticada destas operações com sessão Google continua pendente; não houve cutover de produção.

## Continuação — correção administrativa de progresso em staging

- Foi implementada `POST /api/v1/admin/club/participants/progress`, limitada a administradores, ciclo ativo de livro único e uma participação D1/configuração sem conclusão ou recompensa. A operação grava progresso e espelho canônico juntos em lote, com comparação concorrente e preservação dos demais campos.
- A interface só usa essa rota na ação de corrigir a página de outro participante, com `cf_club_cycle=1` e `cf_admin=1`. Os outros salvamentos não passam por ela; após a confirmação do Worker, não é feita uma segunda gravação da configuração.
- Testes locais: **67/67** na suíte serial, incluindo permissões, limites de página, idempotência concorrente, ciclo livre, duplicidade da configuração e preservação de encontro/histórico. `npm run check` analisou 264 scripts/módulos e `git diff --check` passou. GitHub Actions runs `47391650263` (push) e `47391660023` (pull request) passaram; os dois previews Netlify foram publicados para o commit `bd1332b`.
- O commit `bd1332bedfe0216e982a7cc02ba964ca6c20baf2` foi implantado em `entrelinhas-api-staging` como v33 (`c8a3dea9-fb0c-4f8c-8e57-5e78f9e8895f`), deployment `722d5449-3231-48f3-864c-a2b098c823f9`, em `2026-12-04T18:03:48Z`, com 100% do tráfego de staging. Os 12 módulos foram preservados; o SHA-256 do módulo `domains/club-cycle.mjs` confere com o arquivo do commit (`692c8a77897bbf29d89b7bbc00fc92df977c90fd24c7f225c88fa571514cd7b9`). Bindings D1/R2/Supabase Auth, compatibilidade `2026-11-09` e observabilidade foram preservados. A v32 (`e88461ac-8d34-4d29-a299-62edc9f738b7`) continua como rollback.
- Smoke da v33: `/health` **200** com D1/R2/Auth prontos; a nova rota administrativa sem sessão retornou **401**. O teste local autenticado confirma as permissões e as gravações no D1; nenhuma correção real de progresso foi feita no staging. A tabela temporária de transporte foi removida; nenhum schema ou dado de negócio foi alterado.
- A gravação administrativa real com sessão Google ainda não foi verificada. PR #4 continua draft; produção e Supabase Auth permanecem inalterados.

### Próximos bloqueios antes do cutover

- Migrar e validar os controles ainda pendentes do ciclo (modo livre, confirmação de outras reuniões, reconciliação de duplicidades, encerramento/histórico e uploads de capa/EPUB), além dos fluxos restantes nos outros domínios.
- Comparar os bytes dos 1.089 objetos R2 com uma origem ou backup verificável; a tabela `storage.objects` do projeto Supabase continua sem linhas, então a igualdade integral ainda não foi provada.
- Reexecutar a página de validação com sessão Google na versão atualizada e guardar o resultado/exportação verificável.
- Manter PR #4 como draft e Supabase Auth como autenticação até a paridade de dados e domínio ser comprovada. Não houve cutover de produção.

## Continuação — edição administrativa do encontro ativo em staging

- O commit `63632810bc35d67996cc8038a334ce96fe0ee045` adiciona `PATCH /api/v1/admin/club/cycle/meeting`, disponível somente para administradores e para o ciclo ativo de livro único. A lista de campos inclui nome, tema, data, horários, local, descrição, traje, itens e prazo de confirmação; datas e horários são validados e prazo posterior ao encontro é recusado.
- A gravação atualiza somente `active.meeting` no registro canônico mais recente entre `scoped_settings` e `app_configuracoes`, usando comparação de valor e timestamp. Preserva participantes, confirmações, presença, histórico, extensões do objeto e o espelho antigo; capa e álbum não podem ser trocados por esta ação.
- Com `cf_club_cycle=1`, o formulário encaminha apenas alterações de encontro quando livro, ciclo e recompensa não mudaram. Mudanças de livro/ciclo, arquivos e troca de álbum são recusadas nessa ação; a rota também exige `cf_admin=1` no canário e valida o papel no Worker.
- Suíte local: **72/72** em execução serial; testes focados: **18/18**; `npm run check` analisou 264 scripts e módulos; `git diff --check` passou. GitHub Actions runs `47397235828` (push) e `47397247625` (pull request) passaram; os dois previews Netlify foram publicados.
- O Worker `entrelinhas-api-staging` recebeu a versão 34 (`d032e2e7-0e82-4422-86d4-447ab3129d3c`), deployment `221f990d-6b58-4b55-ad12-d7d889d46cf5`, em `2026-12-04T18:31:42Z`, com 100% do tráfego de staging. A v33 (`c8a3dea9-fb0c-4f8c-8e57-5e78f9e8895f`) está disponível para rollback. Os 12 módulos, bindings D1/R2/Supabase Auth, compatibilidade `2026-11-09` e observabilidade foram preservados; o SHA-256 de `domains/club-cycle.mjs` confere com o commit (`ef1dfd5adbc09ad78a62076f34db08bb992b5d0d7e6a3686d31ce56be2674e74`).
- Smoke da v34: `/health` **200** com D1/R2/Auth prontos; a rota administrativa sem sessão retornou **401**. A tabela temporária de transporte foi removida. Deploy e smoke não alteraram schema nem linhas de negócio em D1/R2.
- Nenhuma edição autenticada real do encontro foi executada nesta publicação. A autenticação Google da versão corrente continua pendente; PR #4 permanece draft e produção/Supabase Auth permanecem inalterados.

## Hotfix v35 — espelho do encontro no Livro do Clube

- A revisão do fluxo legado confirmou que a data e o local do encontro também eram espelhados na linha `clube_livro_atual`. Antes de qualquer uso autenticado da rota da v34, foi incluída a sincronização atômica desses dois campos. Se o ciclo já divergir da linha do livro, a operação retorna conflito para reconciliação, sem sobrescrever o estado divergente.
- Testes locais: **73/73** em execução serial, incluindo sincronização de data/local e recusa de espelho divergente; testes direcionados: **19/19**; `npm run check` analisou 264 scripts/módulos; `git diff --check` passou. GitHub Actions runs `47400480805` (push) e `47400490497` (pull request) passaram; os dois previews Netlify ficaram verdes.
- O commit `364cde0c9894ce1854e283f4ed42145e6d263d71` foi publicado como Worker v35 (`8d971418-a26f-4aea-9118-f7b9b2de8aff`), deployment `8e03080e-ab8f-47b3-afae-f8a916260bb2`, em `2026-12-04T18:44:02Z`, com 100% do tráfego de staging. A v34 (`d032e2e7-0e82-4422-86d4-447ab3129d3c`) permanece disponível para rollback. Os 12 módulos, bindings D1/R2/Supabase Auth, compatibilidade `2026-11-09` e observabilidade foram preservados; o SHA-256 de `domains/club-cycle.mjs` confere com o commit (`f0ec1e1a4f0261c9fef9c09ff96895fcc66b910de7dd1ce220d4f677b8585e16`).
- Smoke da v35: `/health` **200** com D1/R2/Auth prontos; a rota de edição do encontro sem sessão retornou **401**. O transporte temporário foi removido; deploy e smoke não alteraram schema nem linhas de negócio em D1/R2.
- A edição administrativa real do encontro com sessão Google ainda não foi realizada. PR #4 segue draft; não houve cutover nem mudança no Supabase Auth ou na produção.

## Continuação — composição administrativa de notificações em D1

- O commit `4c429ff726b87005a0aaa54e9dde930c5a34f79c` adiciona `POST /api/v1/admin/notifications` ao canário. Somente administradores podem publicar; IDs são idempotentes, destinatários precisam existir e estar ativos, e os campos de categoria/destino são validados. Notificações globais e individuais são gravadas em `app_notificacoes`; a resposta identifica entrega `in_app_only`.
- O compositor v369 usa a API autenticada quando `cf_notifications=1` e exige também `cf_admin=1`. A gravação no D1 de staging não aciona o trigger legado do Supabase nem envia push; o modo Cloudflare informa essa limitação. Os fluxos sem essas flags continuam usando o caminho anterior.
- Testes locais: suíte serial **75/75**, incluindo controles de permissão, destinatário inválido, notificação individual/global, reenvio idempotente e colisão de ID; testes direcionados **4/4**; `npm run check` analisou 264 scripts/módulos; `git diff --check` passou. GitHub Actions `47403454807` (push) e `47403470959` (pull request) passaram; ambos os previews Netlify ficaram prontos.
- O commit foi publicado em `entrelinhas-api-staging` como v36 (`3763d28e-3828-4f5b-9df8-29a968bc6923`), deployment `6d019696-6731-4929-920c-49565d29af5b`, em `2026-12-04T19:08:20Z`, com 100% do tráfego de staging. A v35 (`8d971418-a26f-4aea-9118-f7b9b2de8aff`) permanece como rollback. Os 12 módulos, bindings D1/R2/Supabase Auth, compatibilidade `2026-11-09` e observabilidade foram preservados; o SHA-256 de `worker.mjs` é `7a148ae26785aeada69fde79b40c5b0e561303ee546a0ff0005aee50442d40ee`.
- Smoke da v36: `/health` **200** com D1/R2/Auth prontos; envio administrativo sem sessão **401**. A tabela temporária de transporte foi removida. O deploy e o smoke não fizeram migration nem alteraram linhas de negócio.
- Ainda não foi executado o envio autenticado de uma notificação de teste na versão v36. O teste precisa ser feito com a sessão Google do administrador no preview e deve confirmar a notificação na área in-app; nenhum push é esperado nesta versão.
- Nova varredura AST em 2026-12-04: 566 acessos estáticos a tabelas em 26 tabelas, 20 ocorrências de RPC em 17 nomes, 13 operações Storage, 28 chamadas `fetch` (zero URLs estáticas) e 312 chamadas dinâmicas `from`/`rpc`/`fetch`. A contagem inclui funções antigas sobrescritas e caminhos alternativos; não determina o que executa em runtime.
- Permanecem pendentes: validação autenticada atual, comparação byte a byte dos 1.089 arquivos (a origem consultável ainda não tem objetos em `storage.objects`), paridade das operações restantes do ciclo e migração/validação dos demais fluxos. PR #4 continua draft; Supabase Auth e produção não foram alterados.

## Continuação — edição dos metadados do livro/ciclo ativo em staging

- O commit `093575b340df69b6b5a5853dc625f76fccf85caa` adiciona `PATCH /api/v1/admin/club/cycle/book` ao canário e integra o formulário do ciclo ativo de livro único. Permite editar título, autor, gênero, descrição, páginas, nome/datas do ciclo e recompensas; só o título é obrigatório.
- A gravação exige administrador, espelho D1 sem divergência e o mesmo ciclo ativo. Preserva capa, EPUB, arquivo, encontro, participantes, extensões e histórico. Se alguém já iniciou a leitura, mudar páginas ou data de início retorna conflito. Mudança de páginas atualiza o total dos participantes ativos sem progresso. As precondições e os dois espelhos são confirmados no batch D1; os caminhos de progresso validam o total atual para impedir gravação concorrente com páginas antigas.
- Suíte local: **79/79**; `npm run check` analisou 264 scripts/módulos; `git diff --check` passou. Actions `47409693905` (push) e `47409703915` (PR) passaram. Os previews Netlify dos dois projetos ficaram prontos.
- O Worker `entrelinhas-api-staging` recebeu a v37 (`1f548eaa-91e3-40ee-9328-48672a77b03a`), deployment `fae0e7d1-afa1-4c07-926d-fe8e5b0f879e`, em `2026-12-04T19:47:10Z`, com 100% do tráfego de staging. A v36 (`3763d28e-3828-4f5b-9df8-29a968bc6923`) permanece como rollback. Os 12 módulos, bindings D1/R2/Supabase Auth, compatibilidade `2026-11-09` e observabilidade foram preservados; SHA-256 de `domains/club-cycle.mjs`: `380cdea82e4496d21554874af02553582140ab8697a4eb9e405d40d36720f10c`.
- Smoke da v37: `/health` **200** com D1/R2/Auth prontos; a nova rota administrativa sem sessão retornou **401**. A tabela temporária de transporte foi removida e confirmada ausente. Deploy e smoke não fizeram migrations nem alteraram linhas de negócio.
- Ainda não houve gravação administrativa autenticada real na v37. Continuam pendentes validação com a sessão Google atual, igualdade byte a byte dos 1.089 arquivos R2, push no projeto Supabase antigo, operações restantes do Clube e fluxos dos outros domínios. PR #4 permanece draft; produção e Supabase Auth não foram alterados.
