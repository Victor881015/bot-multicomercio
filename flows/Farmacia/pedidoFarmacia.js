// ═══════════════════════════════════════════════════════════
// FLUJO FARMACIA — pedidoFarmacia.js
// Catálogo desde Google Sheets | Dos sedes | Pago efectivo/transferencia
// ═══════════════════════════════════════════════════════════
const { google } = require('googleapis');
const config     = require('../../config');
const FARMACIA   = require('../../db/config_farmacia');

const auth = new google.auth.GoogleAuth({
  keyFile: 'credentials.json',
  scopes:  ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });

// ── Helpers ───────────────────────────────────────────────
const parseNum = (v) => {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v || '').replace(/[^\d.-]/g, ''));
  return isNaN(n) ? 0 : n;
};

// ── Leer catálogo desde Sheet ─────────────────────────────
const leerCatalogo = async (sheetCatalogo) => {
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: FARMACIA.spreadsheetId,
      range: `${sheetCatalogo}!A2:F`,
    });
    const filas = res.data.values || [];
    // Solo productos activos (col F = SI)
    return filas
      .filter(f => (f[5] || '').toString().toUpperCase() === 'SI')
      .map(f => ({
        id:           f[0] || '',
        producto:     f[1] || '',
        marca:        f[2] || '',
        presentacion: f[3] || '',
        precio:       parseNum(f[4]),
      }));
  } catch (e) {
    console.error('❌ leerCatalogo farmacia:', e.message);
    return [];
  }
};

// ── Mostrar selección de sede ─────────────────────────────
const iniciarFlujoFarmacia = (bot, chatId, estadoUsuario) => {
  estadoUsuario[chatId] = { negocio: 'farmacia', paso: 'elegir_sede' };

  const botonesSedes = FARMACIA.sedes.map(s => ([{
    text: `${s.emoji} ${s.nombre}`,
    callback_data: `farm_sede_${s.id}`
  }]));

  bot.sendMessage(chatId,
    `💊 *¡Buenas tardes!*\n\n` +
    `Bienvenido a su farmacia de confianza 🏥\n\n` +
    `¿En cuál de nuestras sedes desea realizar su pedido?`,
    { parse_mode: 'Markdown', reply_markup: { inline_keyboard: botonesSedes } }
  );
};

// ── Mostrar catálogo paginado ─────────────────────────────
const ITEMS_POR_PAGINA = 8;

const mostrarCatalogoFarmacia = async (bot, chatId, estadoUsuario, pagina = 0) => {
  const sede = FARMACIA.sedes.find(s => s.id === estadoUsuario[chatId]?.sedeId);
  if (!sede) return;

  const catalogo = await leerCatalogo(sede.sheetCatalogo);
  if (catalogo.length === 0) {
    bot.sendMessage(chatId, `⚠️ No hay productos disponibles en este momento.`);
    return;
  }

  estadoUsuario[chatId].catalogo = catalogo;

  const totalPaginas = Math.ceil(catalogo.length / ITEMS_POR_PAGINA);
  const inicio = pagina * ITEMS_POR_PAGINA;
  const pagActual = catalogo.slice(inicio, inicio + ITEMS_POR_PAGINA);

  const botones = pagActual.map(p => ([{
    text: `💊 ${p.producto} ${p.marca} — ${p.presentacion} · $${p.precio.toLocaleString()}`,
    callback_data: `farm_add_${p.id}`
  }]));

  // Paginación
  const navPag = [];
  if (pagina > 0)             navPag.push({ text: '◀️ Anterior', callback_data: `farm_pag_${pagina - 1}` });
  if (pagina < totalPaginas - 1) navPag.push({ text: 'Siguiente ▶️', callback_data: `farm_pag_${pagina + 1}` });
  if (navPag.length > 0) botones.push(navPag);

  // Ver carrito si tiene productos
  const carrito = estadoUsuario[chatId]?.carrito || [];
  if (carrito.length > 0) {
    const total = carrito.reduce((s, i) => s + i.subtotal, 0);
    botones.push([{ text: `🛒 Ver carrito (${carrito.length} productos) · $${total.toLocaleString()}`, callback_data: 'farm_ver_carrito' }]);
  }

  botones.push([{ text: '🔍 Buscar producto por nombre', callback_data: 'farm_buscar' }]);

  const texto =
    `💊 *Catálogo ${sede.nombre}*\n` +
    `_Página ${pagina + 1} de ${totalPaginas}_\n` +
    `───────────────────\n` +
    `Toca el producto para agregarlo al carrito 🛒`;

  bot.sendMessage(chatId, texto, {
    parse_mode: 'Markdown',
    reply_markup: { inline_keyboard: botones }
  });
};

// ── Mostrar carrito ───────────────────────────────────────
const mostrarCarritoFarmacia = (bot, chatId, estadoUsuario) => {
  const carrito = estadoUsuario[chatId]?.carrito || [];
  if (carrito.length === 0) {
    bot.sendMessage(chatId, `🛒 Tu carrito está vacío.\n\nAgrega productos del catálogo 💊`, { parse_mode: 'Markdown' });
    return;
  }

  const total = carrito.reduce((s, i) => s + i.subtotal, 0);
  const lineas = carrito.map((i, idx) =>
    `${idx + 1}. 💊 *${i.producto}* ${i.marca}\n` +
    `   _${i.presentacion}_  ×${i.cantidad}  →  $${i.subtotal.toLocaleString()}`
  ).join('\n');

  bot.sendMessage(chatId,
    `🛒 *Tu carrito:*\n───────────────────\n${lineas}\n───────────────────\n💰 *Total: $${total.toLocaleString()} COP*`,
    {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [
        [{ text: '✅ Confirmar y pagar',    callback_data: 'farm_confirmar'   }],
        [{ text: '➕ Seguir comprando',     callback_data: 'farm_catalogo_0'  }],
        [{ text: '🗑️ Vaciar carrito',       callback_data: 'farm_vaciar'      }],
      ]}
    }
  );
};

// ── Pedir forma de pago ───────────────────────────────────
const pedirFormaPagoFarmacia = (bot, chatId) => {
  bot.sendMessage(chatId,
    `💳 *¿Cómo deseas pagar?*`,
    {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [
        [{ text: '💵 Efectivo contra entrega', callback_data: 'farm_pago_efectivo'      }],
        [{ text: '📲 Transferencia',           callback_data: 'farm_pago_transferencia' }],
      ]}
    }
  );
};

// ── Mostrar datos cuenta ──────────────────────────────────
const mostrarDatosCuentaFarmacia = (bot, chatId) => {
  bot.sendMessage(chatId,
    `📲 *Datos para transferencia:*\n\n` +
    `🏦 Bancolombia\n` +
    `👤 Farmacia Ejemplo\n` +
    `🔢 Cuenta: 123-456789-00\n\n` +
    `📸 *Envía el comprobante de pago como foto* 👇`,
    { parse_mode: 'Markdown' }
  );
};

// ── Guardar pedido en Sheets ──────────────────────────────
const guardarPedidoFarmacia = async (bot, chatId, estadoUsuario, msgId) => {
  const e = estadoUsuario[chatId];
  if (!e?.nombre || !e?.telefono || !e?.direccion || !e?.carrito?.length) return;

  try {
    await bot.editMessageText('⏳ Procesando tu pedido...', { chat_id: chatId, message_id: msgId });

    const sede      = FARMACIA.sedes.find(s => s.id === e.sedeId);
    const total     = e.carrito.reduce((s, i) => s + i.subtotal, 0);
    const idPedido  = `F${Date.now().toString().slice(-6)}`;
    const ahora     = new Date();
    const fechaStr  = ahora.toLocaleDateString('es-CO');
    const horaStr   = ahora.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });

    // Construir filas — estructura A-O
    // A=ID  B=NOMBRE  C=TEL  D=PAGO  E=ESTADO  F=IMAGEN
    // G=PRODUCTO  H=MARCA  I=CANT  J=V/U  K=V/TOTAL
    // L=DIRECCION  M=HORA  N=FECHA  O=TOTAL
    const filas = [];
    e.carrito.forEach((item, index) => {
      if (index === 0) {
        filas.push([
          idPedido,               // A
          e.nombre,               // B
          e.telefono,             // C
          e.formaPago,            // D
          'PENDIENTE',            // E
          e.urlComprobante || '', // F
          item.producto,          // G
          item.marca,             // H
          item.cantidad,          // I
          item.precio,            // J
          item.subtotal,          // K
          e.direccion,            // L
          horaStr,                // M
          fechaStr,               // N
          total                   // O
        ]);
      } else {
        filas.push([
          '', '', '', '', '', '',  // A-F vacíos
          item.producto,           // G
          item.marca,              // H
          item.cantidad,           // I
          item.precio,             // J
          item.subtotal,           // K
          '', '', '', ''           // L-O vacíos
        ]);
      }
    });

    await sheets.spreadsheets.values.append({
      spreadsheetId: FARMACIA.spreadsheetId,
      range: `${sede.sheetPedidos}!A:O`,
      valueInputOption: 'RAW',
      resource: { values: filas }
    });

    // Resumen para el cliente
    const lineas = e.carrito.map(i =>
      `│ • *${i.cantidad}x* ${i.producto} ${i.marca} — $${i.subtotal.toLocaleString()}`
    ).join('\n');
    const comprobante = e.urlComprobante ? `│ 📎 [Ver comprobante](${e.urlComprobante})\n` : '';

    await bot.sendMessage(chatId,
      `✅ *¡PEDIDO ENVIADO!* 💊\n` +
      `┌──────────────────────────\n` +
      `│ 🆔 Pedido *#${idPedido}*\n` +
      `│ 🏥 ${sede.nombre}\n` +
      `│ 📍 ${e.direccion}\n` +
      `│ 💳 ${e.formaPago}\n` +
      comprobante +
      `├──────────────────────────\n` +
      `│ 🛍 *Productos:*\n` +
      lineas + '\n' +
      `├──────────────────────────\n` +
      `│ 💰 *$${total.toLocaleString()} COP*\n` +
      `└──────────────────────────\n\n` +
      `⏱ Tiempo estimado: *30-45 min*\n` +
      `📞 Te contactaremos pronto 💕`,
      {
        parse_mode: 'Markdown',
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: [
          [{ text: '💊 Hacer otro pedido', callback_data: 'hub_farmacia'  }],
          [{ text: '◀️ Volver a comercios', callback_data: 'volver_hub'   }],
        ]}
      }
    );

    // Notificar admin
    const adminId = String(FARMACIA.adminChatId);
    const lineasAdmin = e.carrito.map(i =>
      `   • *${i.cantidad}x* ${i.producto} ${i.marca} — $${i.subtotal.toLocaleString()}`
    ).join('\n');

    bot.sendMessage(adminId,
      `🔔 *NUEVO PEDIDO FARMACIA*\n` +
      `┌──────────────────────────\n` +
      `│ 🆔 *#${idPedido}* · ${sede.nombre}\n` +
      `│ 📅 ${fechaStr} ${horaStr}\n` +
      `├──────────────────────────\n` +
      `│ 👤 *${e.nombre}*\n` +
      `│ 📱 ${e.telefono}\n` +
      `│ 📍 _${e.direccion}_\n` +
      `│ 💳 ${e.formaPago}\n` +
      (e.urlComprobante ? `│ 📎 [Comprobante](${e.urlComprobante})\n` : '') +
      `├──────────────────────────\n` +
      `│ 🛍 *Productos:*\n` +
      lineasAdmin + '\n' +
      `├──────────────────────────\n` +
      `│ 💰 *$${total.toLocaleString()} COP*\n` +
      `└──────────────────────────`,
      {
        parse_mode: 'Markdown',
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: [[
          { text: '✅ Entregado', callback_data: `farm_entregado_${idPedido}` },
          { text: '❌ Cancelar',  callback_data: `farm_cancelado_${idPedido}` },
        ]]}
      }
    ).catch(() => {});

    estadoUsuario[chatId] = { negocio: 'farmacia' };

  } catch (err) {
    console.error('❌ guardarPedidoFarmacia:', err.message);
    bot.sendMessage(chatId, `⚠️ Error al enviar. Contáctanos: 📱 ${FARMACIA.telefono}`);
  }
};

// ── Actualizar estado pedido farmacia ─────────────────────
const actualizarEstadoFarmacia = async (idPedido, nuevoEstado, sedeId) => {
  try {
    const sede = FARMACIA.sedes.find(s => s.id === sedeId) || FARMACIA.sedes[0];
    const res  = await sheets.spreadsheets.values.get({
      spreadsheetId: FARMACIA.spreadsheetId,
      range: `${sede.sheetPedidos}!A:A`,
    });
    const filas = res.data.values || [];

    let filaEncontrada = -1;
    for (let i = 0; i < filas.length; i++) {
      if ((filas[i][0] || '').trim() === idPedido) {
        filaEncontrada = i + 1;
        break;
      }
    }
    if (filaEncontrada === -1) return;

    const ahora      = new Date();
    const hora       = ahora.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
    const estadoFinal = nuevoEstado === 'ENTREGADO' ? `ENTREGADO - ${hora}` : nuevoEstado;

    await sheets.spreadsheets.values.update({
      spreadsheetId: FARMACIA.spreadsheetId,
      range: `${sede.sheetPedidos}!E${filaEncontrada}`,
      valueInputOption: 'RAW',
      resource: { values: [[estadoFinal]] }
    });
  } catch (e) { console.error('❌ actualizarEstadoFarmacia:', e.message); }
};

module.exports = {
  iniciarFlujoFarmacia,
  mostrarCatalogoFarmacia,
  mostrarCarritoFarmacia,
  pedirFormaPagoFarmacia,
  mostrarDatosCuentaFarmacia,
  guardarPedidoFarmacia,
  actualizarEstadoFarmacia,
  leerCatalogo,
};