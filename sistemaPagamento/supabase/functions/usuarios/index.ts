// =====================================================================
// Edge Function "usuarios" — cadastro e inativação de usuários
//
// Por que ela existe: criar usuário e bloquear login exigem a chave
// service_role, que NUNCA pode ir para o navegador. Esta função roda
// no servidor do Supabase, confere se quem chamou é o master
// (administrador@gcv.com, ativo) e só então executa a ação.
//
// Ações (POST, JSON):
//   { acao: "criar",    nome, email, senha }
//   { acao: "inativar", id }   // perfil ativo=false + login bloqueado
//   { acao: "reativar", id }   // perfil ativo=true  + login liberado
// Nada é excluído.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const MASTER_EMAIL = "administrador@gcv.com";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "Método não permitido." }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  // Chaves novas (sb_publishable_/sb_secret_) vêm em JSON; as antigas
  // (anon/service_role) são o reserva enquanto existirem.
  const chave = (json: string, legada: string) => {
    try { const o = JSON.parse(Deno.env.get(json) ?? "{}"); return o.default ?? Object.values(o)[0]; }
    catch { return Deno.env.get(legada); }
  };
  // Prefere as chaves legadas (JWT) enquanto existirem: as novas
  // (sb_publishable_/sb_secret_) não são JWT e versões antigas do
  // cliente as mandavam como Bearer, quebrando a consulta do perfil.
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? chave("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? chave("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
  const admin = createClient(url, service, { auth: { persistSession: false } });

  // Quem está chamando?
  const auth = req.headers.get("Authorization") ?? "";
  const comoUsuario = createClient(url, anon, { global: { headers: { Authorization: auth } } });
  const { data: { user }, error: erroUser } = await comoUsuario.auth.getUser();
  if (erroUser || !user) return json({ erro: "Sessão inválida. Entre de novo." }, 401);

  // Só o master ativo pode gerenciar usuários
  const { data: perfil, error: erroPerfil } = await admin.from("perfis").select("*").eq("id", user.id).maybeSingle();
  if (erroPerfil) return json({ erro: "Erro ao conferir seu perfil: " + erroPerfil.message }, 500);
  if (!perfil?.ativo || perfil.papel !== "master" || String(perfil.email).toLowerCase() !== MASTER_EMAIL) {
    return json({ erro: "Só o master pode cadastrar e inativar usuários." }, 403);
  }

  const corpo = await req.json().catch(() => ({}));
  const { acao } = corpo;

  if (acao === "criar") {
    const nome = String(corpo.nome ?? "").trim();
    const email = String(corpo.email ?? "").trim().toLowerCase();
    const senha = String(corpo.senha ?? "");
    if (!nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ erro: "Informe nome e um e-mail válido." }, 400);
    if (senha.length < 8) return json({ erro: "A senha temporária precisa de pelo menos 8 caracteres." }, 400);

    const { data: existente } = await admin.from("perfis").select("id, ativo").eq("email", email).maybeSingle();
    if (existente) {
      return json({ erro: existente.ativo
        ? "Já existe usuário ativo com esse e-mail."
        : "Esse e-mail já existe e está inativo. Use o botão Reativar na lista." }, 409);
    }

    const { data: novo, error } = await admin.auth.admin.createUser({
      email, password: senha, email_confirm: true, user_metadata: { nome },
    });
    if (error || !novo.user) return json({ erro: "Não consegui criar o usuário: " + (error?.message ?? "") }, 400);

    // O trigger do banco já cria o perfil; este upsert garante nome/papel certos.
    const { error: erroPerfil } = await admin.from("perfis").upsert({
      id: novo.user.id, email, nome,
      papel: email === MASTER_EMAIL ? "master" : "usuario", ativo: true,
    }, { onConflict: "id" });
    if (erroPerfil) {
      // Sem perfil, o usuário não entra. Bloqueia o login (sem excluir nada).
      await admin.auth.admin.updateUserById(novo.user.id, { ban_duration: "876000h" });
      return json({ erro: "Usuário criado sem perfil e bloqueado por segurança: " + erroPerfil.message }, 500);
    }
    return json({ ok: true, id: novo.user.id });
  }

  if (acao === "inativar" || acao === "reativar") {
    const id = String(corpo.id ?? "");
    const { data: alvo } = await admin.from("perfis").select("*").eq("id", id).maybeSingle();
    if (!alvo) return json({ erro: "Usuário não encontrado." }, 404);
    if (String(alvo.email).toLowerCase() === MASTER_EMAIL) {
      return json({ erro: "O master não pode ser inativado." }, 400);
    }
    const ativar = acao === "reativar";

    const { error: erroPerfil } = await admin.from("perfis").update({ ativo: ativar }).eq("id", id);
    if (erroPerfil) return json({ erro: "Erro ao atualizar o perfil: " + erroPerfil.message }, 500);

    // Bloqueia/libera o login de verdade no Authentication (ban, sem excluir)
    const { error: erroBan } = await admin.auth.admin.updateUserById(id, {
      ban_duration: ativar ? "none" : "876000h",
    });
    if (erroBan) {
      await admin.from("perfis").update({ ativo: !ativar }).eq("id", id); // desfaz
      return json({ erro: "Erro ao " + (ativar ? "liberar" : "bloquear") + " o login: " + erroBan.message }, 500);
    }
    return json({ ok: true });
  }

  return json({ erro: "Ação desconhecida." }, 400);
});
