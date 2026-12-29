# Como atualizar o sistema que já está no ar

Ordem importa. Faça fora do horário de uso, porque entre o passo 1 e o 3
a tela antiga para de funcionar (é rápido).

## 1. Banco: rode a migração

Supabase > **SQL Editor** > New query > cole o conteúdo de **`migracao.sql`** > **Run**.

No final ela lista os perfis: confira se `administrador@gcv.com` aparece como
**master** e ativo. Se ele não aparecer, esse usuário ainda não existe em
Authentication > Users — crie lá primeiro e rode a migração de novo.

## 2. Publique a função de usuários

Supabase > **Edge Functions** > **Deploy a new function** (ou "Create function"):

- Nome: **`usuarios`** (exatamente assim)
- Cole o conteúdo de **`supabase/functions/usuarios/index.ts`**
- Deploy

Não precisa configurar chave nenhuma: a função usa as chaves que o próprio
Supabase injeta no servidor. A chave `service_role` continua fora do navegador.

## 3. Troque os arquivos da tela

Substitua na pasta de cada máquina (ou na hospedagem): `index.html`, `style.css`
e `app.js` pelos novos. Os ícones continuam os mesmos.
Se a tela abrir na versão velha, é cache: **Ctrl+F5**.

## 4. Confira (5 minutos)

1. Entre como `administrador@gcv.com`: a aba **Usuários** tem que aparecer.
2. Cadastre um usuário de teste, saia e entre com ele: ele **não** vê a aba Usuários.
3. Volte como master e **inative** o teste: ele não consegue mais entrar.
4. Na aba Salários, confira um funcionário: **Salário final = registro + demais
   colunas**, tudo em R$, e os cards do topo preenchidos.
5. Inative um funcionário qualquer e marque **Mostrar inativos**: ele reaparece
   apagado, com botão de reativar. Nada some do banco.

## Cuidados

- **Não rode o `schema.sql`** no banco atual: ele é só para projeto novo.
- Valores antigos de "Salário final" continuam gravados no banco, mas a tela
  ignora: o final agora é sempre a soma calculada.
- Na importação do Excel, a coluna "salário final" da planilha é ignorada
  pelo mesmo motivo. Importe registro e as demais colunas.
- Cadastro aberto (sign-ups) continua devendo ficar **desativado** em
  Authentication > Providers > Email: quem cria usuário é só o master,
  pela aba Usuários.
