const { parsearPedido, calcularTotal, formatearCarrito } = require('./catalogoDomicilios');
const { escribirPedidoSheet } = require('../../sheets/domiciliosSheets');

// ─── Número de cuenta para transferencias ───────────────────
const CUENTA_TRANSFERENCIA = {
  banco:   'Bancolombia',
  tipo:    'Ahorros',
  numero:  '123-456789-00',   // ← CAMBIA POR TU NÚMERO REAL
  titular: 'Will Domicilios', // ← CAMBIA POR TU NOMBRE REAL
  nit:     '123.456.789-0'    // ← CAMBIA POR TU NIT/CC REAL
};

// ═══════════════════════════════════════════════════════════
const iniciarFlujoDomicilios = (bot, chatId, estadoUsuario) => {
  estadoUsuario[chatId] = {
    ...estadoUsuario[chatId],
    negocio: 'domicilios',
    paso:    'pedir_productos',
    carrito: []
  };

  bot.sendMessage(chatId,
    `🛵 *Domicilios Will*\n───────────────────\n` +
    `📦 Escribe los productos que necesitas:\n\n` +
    `_Ejemplo:_\n2 aceites oliva\n1 arroz caribe\n3 leches alqueria\n\n` +
    `Separados por coma o en líneas distintas 💕`,
    {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [
        [{ text: '📦 Ver catálogo', callback_data: 'dom_ver_catalogo' }],
        [{ text: '◀️ Volver a comercios', callback_data: 'volver_hub' }]
      ]}
    }
  );
};

// ═══════════════════════════════════════════════════════════
const procesarTextoProductos = async (bot, chatId, texto, estadoUsuario) => {
  const items = parsearPedido(texto);

  if (items.length === 0) {
    bot.sendMessage(chatId,
      `⚠️ No reconocí ningún producto.\n\nIntenta: _"2 aceites oliva, 1 arroz caribe"_ 💕\nO toca *Ver catálogo* para ver productos.`,
      {
        parse_mode: 'Markdown',
        reply_markup: { inline_keyboard: [
          [{ text: '📦 Ver catálogo',      callback_data: 'dom_ver_catalogo' }],
          [{ text: '◀️ Volver a comercios', callback_data: 'volver_hub'      }]
        ]}
      }
    );
    return;
  }

  const carrito = estadoUsuario[chatId].carrito || [];
  for (const item of items) {
    const existing = carrito.find(c => c.producto.id === item.producto.id);
    if (existing) existing.cantidad += item.cantidad;
    else carrito.push(item);
  }
  estadoUsuario[chatId].carrito = carrito;

  bot.sendMessage(chatId,
    `┌──────────────────────────┐\n│  🛒 *TU PEDIDO*\n├──────────────────────────┤\n` +
    `${formatearCarrito(carrito)}\n└──────────────────────────┘\n\n¿Deseas agregar algo más o confirmar? 👇`,
    {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [
        [
          { text: '➕ Agregar más', callback_data: 'dom_agregar_mas' },
          { text: '🗑️ Limpiar',    callback_data: 'dom_limpiar'     }
        ],
        [{ text: '✅ Confirmar pedido', callback_data: 'dom_confirmar' }],
        [{ text: '◀️ Volver a comercios', callback_data: 'volver_hub' }]
      ]}
    }
  );
};

// ═══════════════════════════════════════════════════════════
const mostrarCatalogo = (bot, chatId) => {
  const { CATALOGO } = require('./catalogoDomicilios');
  let texto = `📦 *CATÁLOGO DOMICILIOS WILL*\n───────────────────\n`;
  CATALOGO.forEach(p => {
    texto += `· ${p.nombre} ${p.marca} (${p.presentacion}) — $${p.precio.toLocaleString()}\n`;
  });
  texto += `\n_Escribe tu pedido y te mostramos el total_ 💕`;
  bot.sendMessage(chatId, texto, { parse_mode: 'Markdown' });
};

// ═══════════════════════════════════════════════════════════
// Solo 2 opciones: Efectivo y Transferencia (sin Tarjeta)
// ═══════════════════════════════════════════════════════════
const pedirFormaPago = (bot, chatId) => {
  bot.sendMessage(chatId,
    `💳 *¿Cómo vas a pagar?*`,
    {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [
        [
          { text: '💵 Efectivo',      callback_data: 'dom_pago_efectivo'      },
          { text: '📲 Transferencia', callback_data: 'dom_pago_transferencia' }
        ],
        [{ text: '◀️ Volver a comercios', callback_data: 'volver_hub' }]
      ]}
    }
  );
};

// ═══════════════════════════════════════════════════════════
// Mostrar datos de cuenta para transferencia
// ═══════════════════════════════════════════════════════════
const mostrarDatosCuenta = (bot, chatId) => {
  const c = CUENTA_TRANSFERENCIA;
  bot.sendMessage(chatId,
    `┌──────────────────────────┐\n│  📲 *DATOS PARA TRANSFERENCIA*\n├──────────────────────────┤\n` +
    `│ 🏦 Banco: *${c.banco}*\n` +
    `│ 📋 Tipo: *${c.tipo}*\n` +
    `│ 🔢 Número: *${c.numero}*\n` +
    `│ 👤 Titular: *${c.titular}*\n` +
    `│ 🪪 NIT/CC: *${c.nit}*\n` +
    `└──────────────────────────┘\n\n` +
    `📸 *Realiza la transferencia y envía aquí el comprobante (foto o captura)* 💕\n\n` +
    `_Una vez confirmemos el pago, procesamos tu pedido_ ✅`,
    {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [
        [{ text: '❌ Cancelar pedido', callback_data: 'dom_cancelar' }]
      ]}
    }
  );
};

// ═══════════════════════════════════════════════════════════
// Resumen final — FIXED: inline_keyboard correcto
// ═══════════════════════════════════════════════════════════
const mostrarResumenFinal = (bot, chatId, estadoUsuario) => {
  const e     = estadoUsuario[chatId];
  const total = calcularTotal(e.carrito);

  bot.sendMessage(chatId,
    `┌──────────────────────────┐\n│  📋 *RESUMEN DEL PEDIDO*\n├──────────────────────────┤\n` +
    `│ 👤 *${e.nombre}*\n` +
    `│ 📱 ${e.telefono}\n` +
    `│ 📍 ${e.direccion}\n` +
    `│ 💳 ${e.formaPago}\n` +
    `├──────────────────────────┤\n` +
    `${formatearCarrito(e.carrito)}\n` +
    `└──────────────────────────┘\n\n¿Todo correcto? 👇`,
    {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [
        [{ text: '🚀 SOLICITAR PEDIDO',   callback_data: 'dom_enviar_pedido' }],
        [
          { text: '✏️ Editar',  callback_data: 'dom_editar'  },
          { text: '❌ Cancelar', callback_data: 'dom_cancelar' }
        ],
        [{ text: '◀️ Volver a comercios', callback_data: 'volver_hub' }]
      ]}
    }
  );
};

module.exports = {
  iniciarFlujoDomicilios,
  procesarTextoProductos,
  mostrarCatalogo,
  pedirFormaPago,
  mostrarDatosCuenta,
  mostrarResumenFinal
};