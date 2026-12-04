# Preservação de snapshot truncado

## Evidência

Em `entrel_user_snapshot_v260`, o D1 continha um snapshot com exatamente 8.000.000 caracteres e `json_valid(snapshot)=0`. O registro correspondente no Supabase tem 8.848.462 caracteres e 8.849.397 bytes UTF-8.

O ID original, as 17 linhas da tabela e o valor truncado foram preservados. O Supabase não foi alterado.

## Recuperação executada em staging

- O original foi lido em nove partes, usando o ID e o `updated_at` original como condição. Se a origem mudasse durante a leitura, a operação seria interrompida.
- As partes foram gravadas sob um prefixo novo de `migration-preservation/2026-11-11/` no bucket privado existente.
- Todas as partes foram baixadas novamente, comparadas por tamanho e SHA-256 e remontadas.
- O JSON completo remontado é válido e seu hash coincide com o original:
  `527d32cf741bb7b0d38416a38d82f2a7ad73126750d93c5fccd33c5251fd6d8f`.
- Um manifesto versionado descreve ordem, tamanho e hash de cada parte.
- A tabela aditiva `snapshot_archives` vincula manifesto, ID original, dono verificado, hash e versão da origem.
- `GET /api/v1/me/snapshots/v260` exporta somente o arquivo do usuário autenticado, verificando todas as partes e o conteúdo completo antes de responder. Administradores não recebem acesso implícito ao arquivo de outra pessoa.

Os limites atuais do D1 indicam tamanho máximo de 2 MB para string/BLOB/linha; por isso o snapshot grande foi preservado no R2 com metadados no D1. [Limites oficiais](https://developers.cloudflare.com/d1/platform/limits/).

## Reversão e limites

Reverter o código do Worker não remove os objetos preservados nem altera a tabela original. Nenhum arquivo extra foi limpo.

Esta recuperação não torna os demais snapshots automaticamente equivalentes: três das outras 16 linhas ainda têm diferenças de checksum, e outros snapshots históricos também precisam de reconciliação. Os consumidores antigos que consultam diretamente a tabela Supabase ainda precisam ser migrados para o contrato de exportação.

## Reconciliação posterior — 2026-11-28

- A tabela `entrel_user_snapshot_v260` agora tem 18 linhas em cada lado. As 16 linhas abaixo do limite do D1 foram comparadas canonicamente e estão iguais após oito atualizações condicionais. Duas linhas grandes da origem (4.848.480 e 8.853.495 caracteres) foram arquivadas em R2 privado; suas cópias anteriores do D1 também foram preservadas.
- A tabela `entrel_user_library_snapshot_v259` tem 12 linhas em cada lado. Onze linhas correspondem canonicamente; quatro foram atualizadas com guarda otimista. O snapshot de 4.687.651 caracteres foi arquivado em R2, junto das cinco cópias originais do D1.
- Os snapshots globais de `entrel_app_snapshot_v257` e `entrel_app_snapshot_v260` foram novamente sincronizados após a origem avançar. Em 2026-11-29 02:32 UTC, o SHA-256 dos bytes completos da origem e do D1 coincidiu em ambos; os valores anteriores do D1 continuam preservados em R2.
- A rota autenticada existente `/api/v1/me/snapshots/v260` entrega os snapshots grandes de usuário depois de validar todas as partes e o hash completo. A rota `/api/v1/me/snapshots/library-v259` foi adicionada para exportar a biblioteca grande com o mesmo isolamento por dono.
- As partes foram baixadas de volta e verificadas por SHA-256; os arquivos locais de recuperação estão em `.migration-private/`, ignorados pelo Git. Supabase e produção não foram alterados.

O limite documentado de 2.000.000 bytes por linha do D1 impede armazenar esses dois snapshots diretamente em uma única linha. [Limites oficiais do D1](https://developers.cloudflare.com/d1/platform/limits/). Os demais consumidores Supabase e a comparação byte a byte dos objetos ativos do R2 ainda estão pendentes.

### Re-sincronização dos snapshots globais — 2026-11-29 UTC

- A origem avançou em `2026-11-29T02:18:30.012381Z`. Antes da escrita, os dois valores D1 então vigentes foram copiados para `.migration-private/` e para R2 privado, com leitura de retorno e verificação de SHA-256.
- Após atualização condicional, a comparação integral dos bytes deu SHA-256 idêntico em `entrel_app_snapshot_v257` e `entrel_app_snapshot_v260`. Nenhum dado da origem ou da produção foi escrito.
