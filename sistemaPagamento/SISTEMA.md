# Controle de Alteração Salarial

Sistema web para controlar, em um só lugar, as alterações salariais das 13 fazendas, substituindo as 13 planilhas do Excel. Várias máquinas usam o mesmo banco (Supabase) pelo navegador.

## Arquitetura

```
Navegador (index.html + style.css + app.js)
        │  supabase-js (HTTPS, com login)
        ▼
Supabase: Auth (usuários) + PostgreSQL (dados) + RLS (segurança)
```

- **Front-end:** HTML, CSS e JavaScript puro, sem build. A única dependência é o `supabase-js`, carregado por CDN com versão fixa.
- **Back-end:** não há servidor próprio. O Supabase fornece o banco, o login e a API.
- **Segurança:** a chave pública fica no `app.js`, mas as tabelas têm RLS ligado e só aceitam usuários logados.

## Arquivos

| Arquivo | Função |
|---|---|
| `index.html` | Estrutura: tela de login e tela principal |
| `style.css` | Aparência |
| `app.js` | Lógica: login, leitura e gravação, tabela e exportação |
| `schema.sql` | Criação das tabelas, segurança e dados iniciais (projeto novo) |
| `migracao.sql` | Atualização do banco que já existe (perfis, inativação, segurança) |
| `supabase/functions/usuarios/index.ts` | Edge Function que cadastra/inativa usuários (só master) |
| `MIGRACAO.md` | Passo a passo para atualizar o sistema no ar |
| `SISTEMA.md` | Esta documentação |

## Modelo de dados

| Tabela | Conteúdo |
|---|---|
| `fazendas` | As 13 fazendas (id, nome) |
| `tipos` | As "colunas" de valor: Salário registro, Salário final, Insalubridade, Prêmio etc., com a ordem de exibição |
| `funcionarios` | Fazenda, matrícula, nome, função, admissão. A matrícula é única dentro da fazenda |
| `valores` | Um valor por funcionário, **ano** e tipo, com data da última alteração |
| `perfis` | Usuários do sistema: e-mail, nome, papel (`master`/`usuario`) e `ativo` |

**O ano é dado, não coluna.** Para virar o ano não se cria nada no banco: lançam-se valores com o ano novo e a tela mostra as colunas do ano selecionado.

**Salário final é calculado:** salário registro + todas as outras colunas ativas do ano. Ele não é digitado nem importado; valores antigos dele no banco são ignorados. Todas as colunas de valor são em reais (R$).

**Nada é excluído, só inativado.** Funcionário, coluna, valor apagado da célula e usuário ganham `ativo = false`: somem da tela (e do cálculo, no caso de coluna), mas continuam no banco. A caixa "Mostrar inativos" exibe os inativos para reativar. DELETE é proibido nas políticas e por trigger.

## Funcionalidades

- **Login** por e-mail e senha. Usuário inativo não entra.
- **Aba Usuários** (só o master `administrador@gcv.com` vê): cadastra usuário novo e inativa/reativa existente, via Edge Function `usuarios`.
- **Tabela de leitura:** duplo clique na linha abre o formulário do funcionário (botão Alterar, com Inativar/Reativar dentro dele). **+ Funcionário** abre o mesmo formulário em branco (botão Salvar), com os valores do ano selecionado e o salário final calculado ao vivo. Filtro por fazenda e busca por nome, matrícula ou função.
- **Seletor de ano** e botão **+ Ano**.
- **+ Coluna / + Fazenda / + Funcionário** e inativação de funcionário ou coluna (com reativação em "Mostrar inativos"). Salário registro e salário final são colunas protegidas.
- **Exportar** do ano e do filtro atuais, no formato que o usuário escolher: CSV (Excel em português), Excel (.xlsx, valores em R$ somáveis) ou PDF (A3 paisagem, com totais e paginação). As bibliotecas de XLSX/PDF carregam por CDN só quando pedidas.
- **Atualizar:** recarrega do banco. A tela **não atualiza sozinha** quando outra pessoa altera algo.

## Instalação

1. **Projeto:** crie um projeto em supabase.com.
2. **Banco:** abra *SQL Editor*, cole o conteúdo de `schema.sql` e execute.
3. **Usuários:** em *Authentication > Users*, crie o `administrador@gcv.com` (ele vira o master). Publique a Edge Function `usuarios` (veja o `MIGRACAO.md`) e cadastre os demais usuários pela aba Usuários do sistema. Nas configurações de login, **desative o cadastro aberto de novos usuários** (sign-ups).
4. **Chaves:** nas configurações de API do projeto, copie a **URL** e a **chave pública** (anon/publishable). Cole em `SUPABASE_URL` e `SUPABASE_KEY` no topo do `app.js`. Nunca use a chave `service_role` no navegador.
5. **Usar:** coloque os arquivos `index.html`, `style.css` e `app.js` na mesma pasta de cada máquina, ou em uma hospedagem de arquivos estáticos (como o GitHub Pages), e abra o `index.html`. Qualquer máquina com internet acessa o mesmo banco.

## Segurança

- As políticas RLS permitem leitura e escrita apenas a usuários com perfil **ativo**. Sem login, a chave pública não acessa nenhum dado.
- Perfis: o master (`administrador@gcv.com`) gerencia usuários; os demais têm o mesmo acesso aos dados salariais, sem acesso à aba Usuários nem aos perfis dos outros.
- Criar/inativar usuário exige a Edge Function `usuarios`, que roda no servidor com a chave `service_role` e confere se quem chamou é o master. Essa chave nunca vai para o navegador.
- Se o site for hospedado publicamente, qualquer pessoa vê a tela de login, mas só entra quem tem usuário.
- Use senhas fortes e **inative** usuários que saírem da empresa (pela aba Usuários).

## Limitações e cuidados

- **Sem atualização em tempo real:** use o botão *Atualizar* ou F5 para ver o que outro usuário lançou. Se duas pessoas editarem o mesmo campo, vale a última gravação.
- **Backup:** confira no painel do Supabase as regras de backup e de inatividade do seu plano. Como reforço, exporte o XLSX/CSV de cada ano periodicamente.
- **Limite de 1000 linhas por consulta:** o app já busca em páginas. Se o carregamento ficar lento com muitos anos, pode-se carregar só o ano selecionado.
