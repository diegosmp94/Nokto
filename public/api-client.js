import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0';
import { supabaseConfig } from './supabase-config.js';

export const supabase = createClient(supabaseConfig.url, supabaseConfig.publishableKey, {
  auth: {
    flowType: 'pkce',
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false
  }
});

const accountRedirect = (mode) => `${supabaseConfig.siteOrigin}/compte.html?mode=${mode}`;

function memberWithoutSession(user) {
  const metadata = user?.user_metadata || {};
  return {
    id: user?.id || '',
    email: user?.email || '',
    name: metadata.name || '',
    city: metadata.city || '',
    trades: Array.isArray(metadata.trades) ? metadata.trades : [],
    verified: Boolean(user?.email_confirmed_at),
    kind: metadata.kind === 'professionnel' ? 'professionnel' : 'particulier',
    businessName: metadata.businessName || '',
    businessAddress: metadata.businessAddress || '',
    siret: metadata.siret || '',
    professionalStatus: metadata.kind === 'professionnel' ? 'pending' : 'approved',
    termsAccepted: true,
    isAdmin: false
  };
}

function authFailure(error, fallback) {
  if (error.status === 429 || error.code?.startsWith('over_')) return new Error('Trop de demandes. Patientez avant de réessayer et vérifiez vos courriers indésirables.');
  if (error.status >= 500 || error.status === 0 || error.name === 'AuthRetryableFetchError') return new Error('Service momentanément indisponible. Vérifiez votre connexion puis réessayez.');
  if (error.code === 'weak_password') return new Error('Choisissez un mot de passe plus robuste, avec au moins 12 caractères.');
  if (error.code === 'email_address_invalid') return new Error('Vérifiez le format de votre adresse e-mail.');
  return new Error(fallback);
}

async function authenticatedMember() {
  const response = await request('/me');
  return response.member;
}

async function request(path, method = 'GET', body) {
  const { data: { session } } = await supabase.auth.getSession();
  const headers = { apikey: supabaseConfig.publishableKey };
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${supabaseConfig.functionBase}/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'omit'
  }).catch(() => { throw new Error('Connexion au service impossible. Vérifiez votre réseau puis réessayez.'); });
  let result = {};
  try { result = await response.json(); } catch { /* handled as a generic API error */ }
  if (!response.ok) throw Object.assign(new Error(result.error || 'Le service est momentanément indisponible.'), { status: response.status });
  return result;
}

export async function api(path, method = 'GET', body) {
  const route = String(path || '');
  if (route === '/register' && method === 'POST') {
    const kind = body?.kind === 'professionnel' ? 'professionnel' : 'particulier';
    const metadata = kind === 'professionnel' ? {
      kind,
      name: body?.name,
      city: body?.city,
      trades: Array.isArray(body?.trades) ? body.trades : [],
      businessName: body?.businessName || '',
      businessAddress: body?.businessAddress || '',
      siret: body?.siret || ''
    } : { kind };
    const { data, error } = await supabase.auth.signUp({
      email: body?.email,
      password: body?.password,
      options: { data: metadata, emailRedirectTo: accountRedirect('verify') }
    });
    if (error) {
      if (/already registered|already exists/i.test(error.message)) {
        throw new Error('Un compte existe déjà avec cette adresse. Connectez-vous ou demandez un nouveau lien de vérification.');
      }
      throw authFailure(error, 'Création du compte impossible. Vérifiez les informations saisies ou essayez de vous connecter.');
    }
    const member = data.session ? await authenticatedMember() : memberWithoutSession(data.user);
    return { member };
  }
  if (route === '/login' && method === 'POST') {
    const { error } = await supabase.auth.signInWithPassword({ email: body?.email, password: body?.password });
    if (error) {
      if (error.code === 'email_not_confirmed' || /email not confirmed/i.test(error.message)) throw new Error('Vérifiez votre adresse e-mail avant de vous connecter.');
      throw authFailure(error, error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message) ? 'Adresse e-mail ou mot de passe incorrect.' : 'Connexion impossible. Réessayez dans quelques instants.');
    }
    return { member: await authenticatedMember() };
  }
  if (route === '/logout' && method === 'POST') {
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error('Déconnexion impossible.');
    return { ok: true };
  }
  if (route === '/forgot' && method === 'POST') {
    const email = String(body?.email || '').trim();
    if (email) {
      const { error } = await recoveryAuth().resetPasswordForEmail(email, { redirectTo: accountRedirect('recovery') });
      if (error) throw authFailure(error, 'La demande n’a pas pu être envoyée. Réessayez plus tard.');
    }
    return { ok: true };
  }
  if (route === '/resend-verification' && method === 'POST') {
    const email = String(body?.email || '').trim();
    if (email) {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: accountRedirect('verify') }
      });
      if (error) throw authFailure(error, 'Le nouveau lien n’a pas pu être envoyé. Réessayez plus tard.');
    }
    return { ok: true };
  }
  return request(route, method, body);
}

// Keep direct email recovery separate from any account signed in on this device.
export function recoveryAuth() {
  return createClient(supabaseConfig.url, supabaseConfig.publishableKey, {
    auth: { flowType: 'implicit', storageKey: 'mi-recovery', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  }).auth;
}
