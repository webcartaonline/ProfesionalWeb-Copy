/* =========================================================
   Profesional Web · Worker (el "cartero" del formulario)
   ---------------------------------------------------------
   - Si alguien envía el formulario de Contacto (POST /api/contacto),
     este archivo comprueba los datos y te los manda por email
     a profesionalwebs@outlook.com.
   - Todo lo demás (las páginas, imágenes, CSS...) se sirve igual
     que siempre.
   Este archivo NO se publica como página (está en .assetsignore).
   ========================================================= */

const DESTINO = 'profesionalwebs@outlook.com';       // Donde te llegan los mensajes
const REMITENTE = 'formulario@profesionalwebs.com';  // Quién aparece como remitente

// Antispam (Cloudflare Turnstile): solo se aceptan envíos hechos desde tu web.
// La clave secreta NO está aquí: se guarda en Cloudflare como TURNSTILE_SECRET.
const TURNSTILE_ACCION = 'contacto';
const TURNSTILE_DOMINIOS = ['profesionalwebs.com', 'www.profesionalwebs.com'];

const TIPOS = { web: 'Una web', qr: 'Carta digital QR', tienda: 'Tienda online', otro: 'Otra cosa' };

function respuesta(ok, mensaje, estado) {
  return new Response(JSON.stringify({ ok: ok, mensaje: mensaje }), {
    status: estado,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

// Pregunta a Cloudflare si el comprobante antispam es de una persona real.
// Si algo falla, se rechaza el envío (mejor eso que dejar pasar spam).
async function esPersona(token, ip, env) {
  if (!env.TURNSTILE_SECRET || typeof token !== 'string' || !token || token.length > 2048) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip || '' })
    });
    if (!r.ok) return false;
    const res = await r.json();
    return res.success === true && res.action === TURNSTILE_ACCION && TURNSTILE_DOMINIOS.includes(res.hostname);
  } catch (e) {
    return false;
  }
}

// Quita saltos de línea raros y recorta el texto a un máximo de letras
function limpiar(valor, max, multilinea) {
  let t = String(valor || '').trim();
  if (!multilinea) t = t.replace(/[\r\n]+/g, ' ');
  return t.slice(0, max);
}

async function contacto(request, env) {
  if (request.method !== 'POST') return respuesta(false, 'Método no permitido', 405);

  let datos;
  try { datos = await request.formData(); }
  catch (e) { return respuesta(false, 'Datos no válidos', 400); }

  // Trampa para robots: un campo oculto que las personas nunca rellenan.
  // Si viene relleno, fingimos que todo ha ido bien y no enviamos nada.
  if (limpiar(datos.get('web_url'), 200)) return respuesta(true, 'Enviado', 200);

  // Comprobación antispam de Cloudflare Turnstile
  const ip = request.headers.get('CF-Connecting-IP');
  if (!(await esPersona(datos.get('cf-turnstile-response'), ip, env))) {
    return respuesta(false, 'No se ha podido comprobar que eres una persona', 403);
  }

  const nombre = limpiar(datos.get('nombre'), 100);
  const email = limpiar(datos.get('email'), 200);
  const tipo = TIPOS[limpiar(datos.get('tipo'), 20)] || 'No indicado';
  const mensaje = limpiar(datos.get('mensaje'), 5000, true);
  const privacidad = datos.get('privacidad');

  if (!nombre || !email || !privacidad) return respuesta(false, 'Faltan datos obligatorios', 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return respuesta(false, 'Email no válido', 400);

  const texto =
    'Nuevo mensaje desde el formulario de profesionalwebs.com\n\n' +
    'Nombre: ' + nombre + '\n' +
    'Email: ' + email + '\n' +
    'Qué necesita: ' + tipo + '\n\n' +
    'Mensaje:\n' + (mensaje || '(sin mensaje)') + '\n\n' +
    '---\nPara contestar, pulsa "Responder": le llegará directamente a ' + email + '.';

  try {
    await env.EMAIL.send({
      to: DESTINO,
      from: { email: REMITENTE, name: 'Formulario Profesional Web' },
      replyTo: { email: email, name: nombre },
      subject: 'Nuevo contacto: ' + nombre + ' (' + tipo + ')',
      text: texto
    });
  } catch (e) {
    console.log('Error al enviar el email:', e && e.message);
    return respuesta(false, 'No se ha podido enviar', 500);
  }
  return respuesta(true, 'Enviado', 200);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/contacto') return contacto(request, env);
    // Cualquier otra dirección: la página normal de la web
    return env.ASSETS.fetch(request);
  }
};
