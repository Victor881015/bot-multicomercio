// 🌸 Bot Amate Spa — Multi-Sede Pro v3.5 — FACTURA EN SHEETS
// ═══════════════════════════════════════════════════════════
const TelegramBot    = require('node-telegram-bot-api');
const cron           = require('node-cron');
const { google }     = require('googleapis');
const { v4: uuidv4 } = require('uuid');
const config         = require('./config');
const SEDES          = require('./sedes');
const { iniciarFlujoDomicilios, procesarTextoProductos,
        mostrarCatalogo, pedirFormaPago, mostrarDatosCuenta }
      = require('./flows/domicilios/pedidoFlow');
const DOMICILIOS_CONFIG = require('./db/config_domicilios');
const axios          = require('axios');
const fs             = require('fs');

// ── Bot ───────────────────────────────────────────────────
const bot = new TelegramBot(config.TOKEN, { polling: true });
console.log('🌸 Bot Amate Spa — Modo Factura iniciado...');

// ── Google Auth ───────────────────────────────────────────
const auth = new google.auth.GoogleAuth({
  keyFile: 'credentials.json',
  scopes:  ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });

// ═══════════════════════════════════════════════════════════
// PARSEAR NÚMEROS
// ═══════════════════════════════════════════════════════════
const parseNumber = (str) => {
  if (typeof str === 'number') return str;
  if (!str) return 0;
  const cleaned = String(str).replace(/[^\d.-]/g, '');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
};

// ═══════════════════════════════════════════════════════════
// SHEETS (SPA)
// ═══════════════════════════════════════════════════════════
const SHEET_CITAS    = (sede) => sede.sheetName;
const SHEET_PERFILES = (sede) => `${sede.sheetName}_Perfiles`;
const SHEET_ESPERA   = (sede) => `${sede.sheetName}_Espera`;
const SHEET_RESEÑAS  = (sede) => `${sede.sheetName}_Reseñas`;

const leerCitas = async (spreadsheetId, sheetName) => {
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId, range: `${sheetName}!A2:L`,
    });
    return res.data.values || [];
  } catch (e) { console.error('❌ leerCitas:', e.message); return []; }
};

const agregarCita = async (spreadsheetId, sheetName, cita) => {
  if (!spreadsheetId || spreadsheetId === 'TU_ID_REAL_AQUI')
    throw new Error('Sheet no configurado');
  await sheets.spreadsheets.values.append({
    spreadsheetId, range: `${sheetName}!A:L`,
    valueInputOption: 'RAW',
    resource: { values: [[
      cita.id, cita.chatId, cita.nombre, cita.telefono,
      cita.servicio, cita.fecha, cita.hora, 'confirmada',
      'No', cita.profesionalId, 'No', 'No'
    ]]}
  });
};

const actualizarCita = async (spreadsheetId, sheetName, fila, columna, valor) => {
  await sheets.spreadsheets.values.update({
    spreadsheetId, range: `${sheetName}!${columna}${fila}`,
    valueInputOption: 'RAW', resource: { values: [[valor]] }
  });
};

// ═══════════════════════════════════════════════════════════
// PERFILES (SPA)
// ═══════════════════════════════════════════════════════════
const leerPerfilPorNombre = async (spreadsheetId, sheetName, nombre) => {
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId, range: `${sheetName}!A2:G`,
    });
    const filas = res.data.values || [];
    const nombreLimpio = (nombre || '').trim().toLowerCase();
    const idx = filas.findIndex(f => (f[0] || '').trim().toLowerCase() === nombreLimpio);
    return idx >= 0 ? { fila: idx + 2, data: filas[idx] } : null;
  } catch (e) { return null; }
};

const guardarPerfil = async (spreadsheetId, sheetName, perfil) => {
  try {
    const nombreBuscar = (perfil.nombre || '').trim();
    if (!nombreBuscar) return;
    const existing = await leerPerfilPorNombre(spreadsheetId, sheetName, nombreBuscar);
    if (existing) {
      const d = existing.data;
      const puntosAct      = parseInt(d[3] || 0);
      const puntosFinales  = perfil.puntos !== undefined ? (puntosAct + perfil.puntos) : puntosAct;
      const visitasAct     = parseInt(d[4] || 0);
      const visitasFinales = perfil.incrementarVisita ? visitasAct + 1 : visitasAct;
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `${sheetName}!A${existing.fila}:G${existing.fila}`,
        valueInputOption: 'RAW',
        resource: { values: [[
          nombreBuscar,
          perfil.telefono    || d[1] || '',
          perfil.cumpleanos  || d[2] || '',
          puntosFinales, visitasFinales,
          perfil.ultimoServicio || d[5] || '',
          d[6] || ''
        ]]}
      });
    } else {
      const resAll = await sheets.spreadsheets.values.get({
        spreadsheetId, range: `${sheetName}!G2:G`,
      }).catch(() => ({ data: { values: [] } }));
      const ids   = (resAll.data.values || []).flat();
      const maxId = ids.reduce((max, v) => { const n = parseInt(v||0); return n > max ? n : max; }, 0);
      await sheets.spreadsheets.values.append({
        spreadsheetId, range: `${sheetName}!A:G`,
        valueInputOption: 'RAW',
        resource: { values: [[
          nombreBuscar, perfil.telefono||'', perfil.cumpleanos||'',
          perfil.puntos||0, 1, perfil.ultimoServicio||'', maxId + 1
        ]]}
      });
    }
  } catch (e) { console.error('❌ guardarPerfil:', e.message); }
};

const sumarPuntos = async (spreadsheetId, sheetName, nombre) => {
  const perfil = await leerPerfilPorNombre(spreadsheetId, sheetName, nombre);
  if (!perfil) return 0;
  return parseInt(perfil.data[3] || 0);
};

// ── Lista de espera (SPA) ─────────────────────────────────
const leerEspera = async (spreadsheetId, sheetName) => {
  try {
    const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${sheetName}!A2:I` });
    return res.data.values || [];
  } catch (e) { return []; }
};

const agregarEspera = async (spreadsheetId, sheetName, entrada) => {
  await sheets.spreadsheets.values.append({
    spreadsheetId, range: `${sheetName}!A:I`,
    valueInputOption: 'RAW',
    resource: { values: [[
      uuidv4(), String(entrada.chatId), entrada.nombre, entrada.servicio,
      entrada.profesionalId, entrada.fecha, entrada.hora, 'espera', ''
    ]]}
  });
};

const actualizarEspera = async (spreadsheetId, sheetName, fila, estado, fechaNotif = null) => {
  if (fechaNotif !== null) {
    await sheets.spreadsheets.values.update({
      spreadsheetId, range: `${sheetName}!H${fila}:I${fila}`,
      valueInputOption: 'RAW', resource: { values: [[estado, fechaNotif]] }
    });
  } else {
    await sheets.spreadsheets.values.update({
      spreadsheetId, range: `${sheetName}!H${fila}`,
      valueInputOption: 'RAW', resource: { values: [[estado]] }
    });
  }
};

// ── Reseñas (SPA) ─────────────────────────────────────────
const guardarReseña = async (spreadsheetId, sheetName, reseña) => {
  try {
    await sheets.spreadsheets.values.append({
      spreadsheetId, range: `${sheetName}!A:G`,
      valueInputOption: 'RAW',
      resource: { values: [[
        new Date().toLocaleDateString('es-CO'), String(reseña.chatId),
        reseña.nombre||'', reseña.servicio||'', reseña.profesional||'',
        reseña.estrellas||5, reseña.comentario||''
      ]]}
    });
  } catch (e) { console.error('❌ guardarReseña:', e.message); }
};

// ═══════════════════════════════════════════════════════════
// FUNCIONES AUXILIARES PARA DOMICILIOS
// ═══════════════════════════════════════════════════════════
const extraerItem = (item) => {
  if (typeof item !== 'object' || item === null) {
    return { cant: 1, nombre: String(item), marca: '', presentacion: '', precio: 0 };
  }
  const prod = (typeof item.producto === 'object' && item.producto !== null) ? item.producto : item;
  const cant = item.cantidad ?? item.qty ?? item.quantity ?? 1;
  const nombre = prod.nombre ?? prod.name ?? prod.descripcion ?? prod.titulo ?? prod.articulo ?? '(producto)';
  const marca = prod.marca ?? prod.brand ?? '';
  const presentacion = prod.presentacion ?? prod.unidad ?? '';
  const precio = prod.precio ?? prod.price ?? prod.valor ?? item.precio ?? item.price ?? 0;
  return {
    cant: Number(cant) || 1,
    nombre: String(nombre),
    marca: String(marca),
    presentacion: String(presentacion),
    precio: Number(precio) || 0
  };
};

const formatearCarritoTexto = (carrito) =>
  (carrito || []).map(item => {
    const { cant, nombre, marca, presentacion, precio } = extraerItem(item);
    const descripcion = [nombre, marca, presentacion].filter(Boolean).join(' ');
    const subtotal = precio * cant;
    return subtotal > 0
      ? `• *${cant}x* ${descripcion} — $${subtotal.toLocaleString()}`
      : `• *${cant}x* ${descripcion}`;
  }).join('\n');

const calcularTotalCarrito = (carrito) =>
  (carrito || []).reduce((sum, item) => {
    const { cant, precio } = extraerItem(item);
    return sum + (cant * precio);
  }, 0);

// ═══════════════════════════════════════════════════════════
// ACTUALIZAR ESTADO DE PEDIDO (columna E)
// Solo actualiza la PRIMERA fila del pedido (la que tiene ID en col A)
// Si es ENTREGADO, escribe la hora en columna P
// ═══════════════════════════════════════════════════════════
const actualizarEstadoPedido = async (idPedido, nuevoEstado) => {
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: DOMICILIOS_CONFIG.spreadsheetId,
      range: `${DOMICILIOS_CONFIG.sheetName}!A:A`,
    });
    const filas = res.data.values || [];

    // El ID solo aparece UNA vez (primera fila del pedido)
    // Las demás filas del mismo pedido tienen col A vacía
    let filaEncontrada = -1;
    for (let i = 0; i < filas.length; i++) {
      if ((filas[i][0] || '').trim() === idPedido) {
        filaEncontrada = i + 1; // fila real en Sheet (1-based)
        break;
      }
    }

    if (filaEncontrada === -1) {
      console.error(`❌ Pedido ${idPedido} no encontrado`);
      return;
    }

    const ahora = new Date();
    const horaEntrega = ahora.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
    const estadoFinal = nuevoEstado === 'ENTREGADO'
      ? `ENTREGADO - ${horaEntrega}`
      : nuevoEstado;

    await sheets.spreadsheets.values.update({
      spreadsheetId: DOMICILIOS_CONFIG.spreadsheetId,
      range: `${DOMICILIOS_CONFIG.sheetName}!E${filaEncontrada}`,
      valueInputOption: 'RAW',
      resource: { values: [[estadoFinal]] }
    });

  } catch (e) { console.error('Error actualizando estado:', e.message); }
};

const leerHistorialDomicilios = async () => {
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: DOMICILIOS_CONFIG.spreadsheetId,
      range: `${DOMICILIOS_CONFIG.sheetName}!A2:P`, // P = hora entrega
    });
    return res.data.values || [];
  } catch (e) { console.error('❌ leerHistorialDomicilios:', e.message); return []; }
};

const FILTROS_NAV = {
  inline_keyboard: [
    [{ text: '🕐 Pendientes', callback_data: 'dom_hist_pendientes' }, { text: '✅ Entregados', callback_data: 'dom_hist_entregados' }],
    [{ text: '❌ Cancelados', callback_data: 'dom_hist_cancelados' }, { text: '📋 Todos',      callback_data: 'dom_hist_todos'      }]
  ]
};

const mostrarHistorialDomicilios = async (chatId, filtro = 'todos') => {
  try {
    const filas = await leerHistorialDomicilios();

    if (filas.length === 0) {
      await bot.sendMessage(chatId, `🛵 *Panel de Domicilios*\n\n_Sin pedidos aún_ 🌸`, { parse_mode: 'Markdown' });
      return;
    }

    // ─────────────────────────────────────────────────────────
    // FIX: Google Sheets trunca filas cuando las primeras celdas
    // están vacías. Normalizamos cada fila a 15 celdas.
    // ─────────────────────────────────────────────────────────
    const normalizarFila = (f) => {
      const fila = [...f];
      while (fila.length < 15) fila.push('');
      return fila;
    };

    const pedidos = {};
    let currentId = null;

    for (const filaRaw of filas) {
      if (!filaRaw || filaRaw.length === 0) continue;

      const f    = normalizarFila(filaRaw);
      const colA = (f[0] || '').trim();

      if (colA) {
        // ── Fila principal O adicional ─────────────────────
        // Si el pedido ya existe con este ID → es fila adicional de producto
        if (pedidos[colA]) {
          currentId = colA;
          const nombreProd = (f[6] || '').trim();
          if (nombreProd) {
            pedidos[colA].productos.push({
              producto:       nombreProd,
              marca:          f[7]  || '',
              cantidad:       f[8]  || '1',
              precioUnitario: parseNumber(f[9]),
              precioTotal:    parseNumber(f[10])
            });
          }
          continue; // saltar al siguiente registro
        }

        // Pedido nuevo (primera fila con este ID)
        currentId = colA;
        if (!pedidos[currentId]) {
          pedidos[currentId] = {
            id:           currentId,
            nombre:       f[1]  || '',
            telefono:     f[2]  || '',
            pago:         f[3]  || '',
            estado:       (f[4] || 'PENDIENTE').trim().toUpperCase(),
            url:          f[5]  || '',
            direccion:    f[11] || '',   // L
            hora:         f[12] || '',   // M
            fecha:        f[13] || '',   // N
            totalGeneral: parseNumber(f[14]), // O
            productos:    []
          };
        }
        // Agregar el producto de la primera fila si existe
        const nombreProd = (f[6] || '').trim();
        if (nombreProd) {
          pedidos[currentId].productos.push({
            producto:       nombreProd,
            marca:          f[7]  || '',
            cantidad:       f[8]  || '1',
            precioUnitario: parseNumber(f[9]),
            precioTotal:    parseNumber(f[10])
          });
        }

      } else if (currentId && pedidos[currentId]) {
        // ── Fila adicional de producto (col A repetida o vacía) ──
        // Ahora que guardamos idPedido en col A de todas las filas,
        // estas filas llegan completas y f[6] siempre es el producto.
        const nombreProd = (f[6] || '').trim();
        if (nombreProd) {
          pedidos[currentId].productos.push({
            producto:       nombreProd,
            marca:          f[7]  || '',
            cantidad:       f[8]  || '1',
            precioUnitario: parseNumber(f[9]),
            precioTotal:    parseNumber(f[10])
          });
        }
      }
    }

    // Estadísticas
    const todosList = Object.values(pedidos);
    const totalPend = todosList.filter(p => p.estado === 'PENDIENTE').length;
    const totalEntr = todosList.filter(p => p.estado === 'ENTREGADO').length;
    const totalCanc = todosList.filter(p => p.estado === 'CANCELADO').length;
    const totalPed  = todosList.length;

    const labelsFiltro = {
      todos:      '📋 Todos',
      pendientes: '🕐 Pendientes',
      entregados: '✅ Entregados',
      cancelados: '❌ Cancelados'
    };

    const header =
      `🛵 *PANEL DE DOMICILIOS*\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `🕐 Pendientes  *${String(totalPend).padStart(3)}*   ✅ Entregados  *${String(totalEntr).padStart(3)}*\n` +
      `❌ Cancelados  *${String(totalCanc).padStart(3)}*   📦 Total       *${String(totalPed).padStart(3)}*\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `_Mostrando: ${labelsFiltro[filtro]}_`;

    await bot.sendMessage(chatId, header, { parse_mode: 'Markdown', reply_markup: FILTROS_NAV });

    // Filtrar y renderizar cards
    const lista = todosList
      .filter(p => {
        if (filtro === 'pendientes') return p.estado === 'PENDIENTE';
        if (filtro === 'entregados') return p.estado === 'ENTREGADO';
        if (filtro === 'cancelados') return p.estado === 'CANCELADO';
        return true;
      })
      // Evitar cards completamente vacías
      .filter(p => p.nombre || p.productos.length > 0)
      .slice(-15)
      .reverse();

    if (lista.length === 0) {
      await bot.sendMessage(chatId, `_Sin pedidos en esta categoría_ 💕`, { parse_mode: 'Markdown' });
      return;
    }

    for (const p of lista) {
      // Estado y hora de entrega
      const esEntregado   = p.estado.startsWith('ENTREGADO');
      const horaDelEstado = p.estado.includes(' - ') ? p.estado.split(' - ')[1] : '';
      const estadoBanner  =
        esEntregado          ? '✅ ENTREGADO' :
        p.estado === 'CANCELADO' ? '❌ CANCELADO' : '🕐 PENDIENTE';
      const horaEntregaLinea = (esEntregado && horaDelEstado)
        ? `│ 🚚 _Entregado: ${horaDelEstado}_\n`
        : '';

      const lineasProductos = p.productos.length > 0
        ? p.productos.map(prod => {
            const sub = prod.precioTotal > 0
              ? ` — $${prod.precioTotal.toLocaleString()}`
              : '';
            return `   • *${prod.cantidad}x* ${prod.producto}${sub}`;
          }).join('\n')
        : `   _Sin productos registrados_`;

      const comprobanteLinea = p.url ? `│ 📎 [Ver comprobante](${p.url})\n` : '';

      const totalPedido = p.totalGeneral ||
        p.productos.reduce((sum, prod) => sum + prod.precioTotal, 0);

      const totalLinea = totalPedido > 0
        ? `│ 💰 *$${totalPedido.toLocaleString()} COP*\n`
        : `│ 💰 _Total no registrado_\n`;

      const card =
        `┌────────────────────────────\n` +
        `│ ${estadoBanner}  ·  *#${p.id}*\n` +
        `│ 📅 ${p.fecha || '—'} ${p.hora || ''}\n` +
        `├────────────────────────────\n` +
        `│ 👤 *${p.nombre || 'Sin nombre'}*\n` +
        `│ 📱 ${p.telefono || '—'}\n` +
        `│ 📍 _${p.direccion || 'Sin dirección'}_\n` +
        `│ 💳 ${p.pago || '—'}\n` +
        comprobanteLinea +
        horaEntregaLinea +
        `├────────────────────────────\n` +
        `│ 🛍 *Productos:*\n` +
        lineasProductos + `\n` +
        `├────────────────────────────\n` +
        totalLinea +
        `└────────────────────────────`;

      const markup = (!esEntregado && p.estado !== 'CANCELADO')
        ? { inline_keyboard: [[
            { text: '✅ Marcar entregado', callback_data: `dom_entregado_${p.id}` },
            { text: '❌ Cancelar',         callback_data: `dom_cancelado_${p.id}`  }
          ]]}
        : undefined;

      await bot.sendMessage(chatId, card, {
        parse_mode: 'Markdown',
        disable_web_page_preview: true,
        ...(markup ? { reply_markup: markup } : {})
      }).catch(err => {
        console.error('❌ Card pedido:', err.message);
        // Fallback sin Markdown si hay error de parseo
        bot.sendMessage(chatId, card.replace(/\*/g, '').replace(/_/g, ''), {
          disable_web_page_preview: true,
          ...(markup ? { reply_markup: markup } : {})
        }).catch(() => {});
      });
    }

  } catch (e) {
    console.error('❌ mostrarHistorialDomicilios:', e.message);
    bot.sendMessage(chatId, `❌ Error al leer historial: ${e.message}`);
  }
};

// ═══════════════════════════════════════════════════════════
// CATÁLOGO DE SERVICIOS (SPA)
// ═══════════════════════════════════════════════════════════
const SERVICIOS = [
  { id: 1, emoji: '💅', nombre: 'Manicure',         precio: 20000, duracion: 30,  puntos: 10, foto: null },
  { id: 2, emoji: '🦶', nombre: 'Pedicure',          precio: 25000, duracion: 45,  puntos: 12, foto: null },
  { id: 3, emoji: '✂️', nombre: 'Corte de cabello',  precio: 25000, duracion: 45,  puntos: 12, foto: null },
  { id: 4, emoji: '🎨', nombre: 'Tinte completo',    precio: 80000, duracion: 120, puntos: 40, foto: null },
  { id: 5, emoji: '🌿', nombre: 'Depilación cejas',  precio: 15000, duracion: 20,  puntos: 7,  foto: null },
  { id: 6, emoji: '💆', nombre: 'Facial hidratante', precio: 45000, duracion: 60,  puntos: 22, foto: null },
  { id: 7, emoji: '🧖', nombre: 'Masaje relajante',  precio: 60000, duracion: 60,  puntos: 30, foto: null },
  { id: 8, emoji: '💄', nombre: 'Maquillaje',        precio: 50000, duracion: 60,  puntos: 25, foto: null },
];

const COMBOS = [
  { id: 'c1', emoji: '✨', nombre: 'Combo Mani + Pedi',     servicios: [1,2],   precio: 40000, duracion: 75,  puntos: 25, descripcion: 'Manicure + Pedicure con 10% off' },
  { id: 'c2', emoji: '🌟', nombre: 'Combo Facial + Masaje', servicios: [6,7],   precio: 95000, duracion: 120, puntos: 55, descripcion: 'Facial hidratante + Masaje relajante' },
  { id: 'c3', emoji: '👑', nombre: 'Combo Beauty Total',    servicios: [1,5,8], precio: 75000, duracion: 110, puntos: 45, descripcion: 'Manicure + Cejas + Maquillaje' },
];

const PUNTOS_POR_DESCUENTO = 100;
const HORAS_SEMANA         = ['9:00 AM','10:00 AM','11:00 AM','12:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM','6:00 PM'];
const HORAS_SABADO         = ['10:00 AM','11:00 AM','12:00 PM','2:00 PM','3:00 PM'];
const MAX_CITAS_ACTIVAS    = 2;
const MIN_ANTICIPACION_H   = 2;
const HORA_CORTE_DIA       = 17;

// ── Estado por usuario ────────────────────────────────────
const estadoUsuario = {};

// ═══════════════════════════════════════════════════════════
// HELPERS (SPA)
// ═══════════════════════════════════════════════════════════
const getSede = (chatId) => {
  const sedeId = estadoUsuario[chatId]?.sedeId;
  return sedeId ? SEDES.find(s => s.id === sedeId) || null : null;
};

const validarTelefono = (t) => /^[+\d\s\-()]{7,15}$/.test(t.trim());

const notificarAdmin = (sede, texto) => {
  if (sede?.adminChatId)
    bot.sendMessage(String(sede.adminChatId), texto, { parse_mode: 'Markdown' }).catch(() => {});
};

const esAdmin = (chatId) =>
  SEDES.some(s => String(s.adminChatId) === String(chatId)) ||
  String(chatId) === String(DOMICILIOS_CONFIG.adminChatId);

const horasOcupadasProfesional = async (spreadsheetId, sheetName, fecha, profesionalId) => {
  const citas    = await leerCitas(spreadsheetId, sheetName);
  const ocupadas = new Set();
  citas
    .filter(c => c[5] === fecha && c[7] === 'confirmada' && String(c[9]) === String(profesionalId))
    .forEach(c => {
      const srv      = SERVICIOS.find(s => `${s.emoji} ${s.nombre}` === c[4]);
      const duracion = srv ? srv.duracion : 30;
      const todas    = [...HORAS_SEMANA, ...HORAS_SABADO];
      const idx      = todas.indexOf(c[6]);
      let minAcum    = 0;
      for (let i = idx; i < todas.length && minAcum < duracion; i++) {
        ocupadas.add(todas[i]); minAcum += 60;
      }
    });
  return ocupadas;
};

const parsearFechaCita = (fechaStr, horaStr) => {
  const [dia, mes, anio] = fechaStr.split('/');
  const horaLimpia = horaStr.replace(' AM','').replace(' PM','');
  const [hora, min] = horaLimpia.split(':');
  let horaNum = parseInt(hora);
  if (horaStr.includes('PM') && horaNum !== 12) horaNum += 12;
  if (horaStr.includes('AM') && horaNum === 12) horaNum = 0;
  return new Date(anio, mes - 1, dia, horaNum, parseInt(min) || 0);
};

const fechaHoyStr = () => {
  const h = new Date();
  return `${String(h.getDate()).padStart(2,'0')}/${String(h.getMonth()+1).padStart(2,'0')}/${h.getFullYear()}`;
};

const getPrecioServicio = (nombreServicio) => {
  const srv   = SERVICIOS.find(s => `${s.emoji} ${s.nombre}` === nombreServicio);
  const combo = COMBOS.find(co => `${co.emoji} ${co.nombre}` === nombreServicio);
  return srv ? srv.precio : combo ? combo.precio : 0;
};

// ═══════════════════════════════════════════════════════════
// UI (SPA)
// ═══════════════════════════════════════════════════════════
const botonesSeleccionSede = () => {
  const filas = [];
  for (let i = 0; i < SEDES.length; i += 2) {
    const fila = [{ text: `${SEDES[i].emoji} ${SEDES[i].nombre}`, callback_data: `sede_${SEDES[i].id}` }];
    if (SEDES[i+1]) fila.push({ text: `${SEDES[i+1].emoji} ${SEDES[i+1].nombre}`, callback_data: `sede_${SEDES[i+1].id}` });
    filas.push(fila);
  }
  return filas;
};

const construirBotonesServicios = () => [
  ...SERVICIOS.map(s => [{
    text: `${s.emoji}  ${s.nombre}  ·  💰 $${(s.precio/1000).toFixed(0)}k  ·  ⭐${s.puntos}pts`,
    callback_data: `srv_${s.id}`
  }]),
  [{ text: '🎁 Ver Combos con descuento', callback_data: 'ver_combos' }]
];

const mensajeServicios = (sede) =>
  `🌸 *${sede.nombre}*\n───────────────────\n✨ *¿Qué servicio deseas hoy?*\n\n_⭐ = puntos que ganarás_ 💕`;

const construirBotonesProfesionales = (servicio, profesionales) => {
  const rows = profesionales.map(p => [{
    text: `${p.emoji}  ${p.nombre}${p.especialidades && p.especialidades.includes(servicio.id) ? ' ⭐' : ''}  ·  ${p.rol}  ·  ${p.horario}`,
    callback_data: `prof_${p.id}`
  }]);
  rows.push([{ text: '◀️ Volver', callback_data: 'volver_servicios' }]);
  return rows;
};

const generarCalendario = (mes, anio) => {
  const hoy        = new Date();
  const diasMes    = new Date(anio, mes + 1, 0).getDate();
  const primerDia  = new Date(anio, mes, 1).getDay();
  const nombresMes = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  const botones    = [];
  botones.push([{ text: `✨ ${nombresMes[mes]} ${anio}`, callback_data: 'noop' }]);
  botones.push(['Lu','Ma','Mi','Ju','Vi','Sa','Do'].map(d => ({ text: d, callback_data: 'noop' })));
  let semana = Array(primerDia === 0 ? 6 : primerDia - 1).fill({ text: ' ', callback_data: 'noop' });
  const horaCorteAlcanzada = hoy.getHours() >= HORA_CORTE_DIA;
  for (let dia = 1; dia <= diasMes; dia++) {
    const fecha     = new Date(anio, mes, dia);
    const diaSemana = fecha.getDay();
    const hoyInit   = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    const esHoy     = fecha.getTime() === hoyInit.getTime();
    if (diaSemana === 0 || fecha < hoyInit || (esHoy && horaCorteAlcanzada)) {
      semana.push({ text: `${dia}`, callback_data: 'noop' });
    } else {
      const fs2 = `${String(dia).padStart(2,'0')}/${String(mes+1).padStart(2,'0')}/${anio}`;
      semana.push({ text: `${dia}`, callback_data: `fecha_${fs2}` });
    }
    if (semana.length === 7) { botones.push([...semana]); semana = []; }
  }
  if (semana.length > 0) {
    while (semana.length < 7) semana.push({ text: ' ', callback_data: 'noop' });
    botones.push([...semana]);
  }
  const mesSig  = mes === 11 ? 0 : mes + 1;
  const anioSig = mes === 11 ? anio + 1 : anio;
  botones.push([
    { text: '◀️ Ant', callback_data: `mes_${mes===0?11:mes-1}_${mes===0?anio-1:anio}` },
    { text: 'Sig ▶️', callback_data: `mes_${mesSig}_${anioSig}` }
  ]);
  botones.push([{ text: '◀️ Volver a profesional', callback_data: 'volver_profesional' }]);
  return { reply_markup: { inline_keyboard: botones } };
};

const cardResumen = (e, sede) =>
  `┌──────────────────────┐\n│  ✨ *RESUMEN DE TU CITA*\n├──────────────────────┤\n` +
  `│ ${e.servicio.emoji} *${e.servicio.nombre}*\n` +
  `│ ${e.profesional ? `${e.profesional.emoji} ${e.profesional.nombre}  ·  ${e.profesional.rol}` : '👩 Por asignar'}\n` +
  `│ 📅 ${e.fecha}  ·  ⏰ ${e.hora}\n│ 💰 $${e.servicio.precio.toLocaleString()} COP\n` +
  `│ ⭐ +${e.servicio.puntos} puntos\n│ 📍 ${sede.nombre}\n└──────────────────────┘\n\n¿Todo bien? Confirma o edita 👇`;

const cardConfirmada = (cita, servicio, prof, sede, puntosTotal) => {
  const mapUrl = `https://maps.google.com/?q=${sede.lat},${sede.lng}`;
  return (
    `┌──────────────────────┐\n│  🎉 *¡CITA CONFIRMADA!* 🌸\n├──────────────────────┤\n` +
    `│ ${servicio.emoji} *${servicio.nombre}*\n` +
    `│ ${prof ? `${prof.emoji} ${prof.nombre}  ·  ${prof.rol}` : ''}\n` +
    `│ 📅 ${cita.fecha}  ·  ⏰ ${cita.hora}\n│ 💰 $${servicio.precio.toLocaleString()} COP\n` +
    `│ 📍 [${sede.nombre}](${mapUrl})\n│ 🆔 \`${cita.id.slice(0,8).toUpperCase()}\`\n` +
    (puntosTotal ? `│ ⭐ Acumulados: *${puntosTotal} puntos*\n` : '') +
    `└──────────────────────┘\n\n⏰ _Te recordaremos 24h y 1h antes_ 💕\n🌸 *¡Te esperamos con amor!*`
  );
};

// ═══════════════════════════════════════════════════════════
// MOSTRAR SELECCIÓN DE SEDE
// ═══════════════════════════════════════════════════════════
const mostrarSeleccionSede = (chatId, extra = '') => {
  bot.sendMessage(chatId,
    `${extra}🌸 *¿En cuál sede de Amate Spa te atendemos?*\n\nTenemos *${SEDES.length} sede${SEDES.length > 1 ? 's' : ''}* disponibles 💕`,
    { parse_mode: 'Markdown', reply_markup: { inline_keyboard: botonesSeleccionSede() } }
  );
};

// ═══════════════════════════════════════════════════════════
// COMANDOS
// ═══════════════════════════════════════════════════════════
bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  delete estadoUsuario[chatId];
  const { mostrarHub } = require('./utils/hubMenu');
  mostrarHub(bot, chatId, msg.from.first_name);
});

bot.onText(/\/reiniciar/, (msg) => {
  const chatId = msg.chat.id;
  const sedeId = estadoUsuario[chatId]?.sedeId;
  estadoUsuario[chatId] = sedeId ? { sedeId } : {};
  bot.sendMessage(chatId, `🔄 *Reiniciado.* Usa el menú para continuar 💕`, { parse_mode: 'Markdown', ...menuPrincipal });
});

bot.onText(/^\/domicilios$/, async (msg) => {
  const chatId = msg.chat.id;
  if (!esAdmin(chatId)) return;
  bot.sendMessage(chatId,
    `🛵 *Panel Domicilios*\n\n¿Qué quieres ver?`,
    { parse_mode: 'Markdown', reply_markup: FILTROS_NAV }
  );
});

// ═══════════════════════════════════════════════════════════
// HANDLER FOTO — comprobante transferencia domicilios
// ═══════════════════════════════════════════════════════════
bot.on('photo', async (msg) => {
  const chatId = msg.chat.id;
  const estado = estadoUsuario[chatId];
  if (estado?.negocio !== 'domicilios' || estado?.paso !== 'esperando_comprobante') return;

  try {
    const fileId = msg.photo[msg.photo.length - 1].file_id;
    const fileInfo = await bot.getFile(fileId);
    const urlComprobante = `https://api.telegram.org/file/bot${config.TOKEN}/${fileInfo.file_path}`;
    estadoUsuario[chatId].urlComprobante = urlComprobante;
    estadoUsuario[chatId].comprobanteFileId = fileId;

    const nombre = estado.nombre || 'Cliente';
    const telefono = estado.telefono || '';

    await bot.sendMessage(chatId,
      `✅ *¡Comprobante recibido!*\n\n` +
      `👤 *${nombre}*\n` +
      (telefono ? `📱 ${telefono}\n\n` : '\n') +
      `Gracias por confiar en nosotros 💕`,
      { parse_mode: 'Markdown' }
    );

    if (!estado.nombre) {
      estadoUsuario[chatId].paso = 'pedir_nombre_dom';
      bot.sendMessage(chatId, `👤 ¿Cuál es tu *nombre completo*?`, { parse_mode: 'Markdown' });
    } else if (!estado.telefono) {
      estadoUsuario[chatId].paso = 'pedir_telefono_dom';
      bot.sendMessage(chatId, `📱 ¿Cuál es tu número de teléfono?`, { parse_mode: 'Markdown' });
    } else if (!estado.direccion) {
      estadoUsuario[chatId].paso = 'pedir_direccion_dom';
      bot.sendMessage(chatId, `📍 ¿Cuál es la *dirección de entrega*?`, { parse_mode: 'Markdown' });
    } else {
      estadoUsuario[chatId].paso = 'confirmar_pedido_dom';
      const e = estadoUsuario[chatId];
      const total = calcularTotalCarrito(e.carrito);
      const lineasCarrito = formatearCarritoTexto(e.carrito);
      const urlLinea = e.urlComprobante ? `│ 📎 [Ver comprobante](${e.urlComprobante})\n` : '';

      bot.sendMessage(chatId,
        `┌──────────────────────────┐\n│ 🛵 *RESUMEN DE TU PEDIDO*\n├──────────────────────────┤\n` +
        `│ 👤 *${e.nombre}*\n│ 📱 ${e.telefono}\n│ 📍 ${e.direccion}\n│ 💳 ${e.formaPago}\n` +
        urlLinea +
        `├──────────────────────────┤\n` +
        lineasCarrito.split('\n').map(l => `│ ${l}`).join('\n') + '\n' +
        `├──────────────────────────┤\n│ 💰 TOTAL: *$${total.toLocaleString()} COP*\n└──────────────────────────┘\n\n_¿Todo correcto?_ 👇`,
        { parse_mode: 'Markdown', disable_web_page_preview: true,
          reply_markup: { inline_keyboard: [
            [{ text: '✅ Confirmar pedido', callback_data: 'dom_enviar_pedido' }],
            [{ text: '✏️ Editar productos',  callback_data: 'dom_editar'        }],
            [{ text: '❌ Cancelar',          callback_data: 'dom_cancelar'      }]
          ]}
        }
      );
    }
  } catch(e) {
    console.error('Error comprobante:', e.message);
    bot.sendMessage(chatId, `❌ Error al procesar el comprobante. Intenta de nuevo.`);
  }
});

// ═══════════════════════════════════════════════════════════
// CALLBACKS
// ═══════════════════════════════════════════════════════════
bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const data   = query.data;
  const msgId  = query.message.message_id;
  bot.answerCallbackQuery(query.id);
  if (data === 'noop') return;

  // ── Volver al hub ─────────────────────────────────────────
  if (data === 'volver_hub') {
    const { mostrarHub } = require('./utils/hubMenu');
    try { await bot.deleteMessage(chatId, msgId); } catch(e) {}
    mostrarHub(bot, chatId, query.from.first_name);
    return;
  }

  // ── Ver catálogo domicilios ───────────────────────────────
  if (data === 'dom_ver_catalogo') {
    mostrarCatalogo(bot, chatId);
    return;
  }

  // ── Historial domicilios (solo admin) ─────────────────────
  if (data.startsWith('dom_hist_')) {
    if (!esAdmin(chatId)) return;
    const filtro = data.replace('dom_hist_', '');
    await mostrarHistorialDomicilios(chatId, filtro);
    return;
  }

  // ── HUB ───────────────────────────────────────────────────
  if (data === 'hub_spa') {
    estadoUsuario[chatId] = { negocio: 'spa' };
    const botonesSedes = SEDES.map(s => [{ text: `${s.emoji} ${s.nombre}  ·  ${s.direccion}`, callback_data: `sede_${s.id}` }]);
    botonesSedes.push([{ text: '🏠 Ver todos los comercios', callback_data: 'volver_hub' }]);
    bot.editMessageText(`💆 *Amate Spa*\n\n¿A cuál sede vas hoy?`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'Markdown', reply_markup: { inline_keyboard: botonesSedes } });
    return;
  }

  if (data === 'hub_barberia') {
    estadoUsuario[chatId] = { negocio: 'barberia' };
    bot.editMessageText(`✂️ *Barbería Kronos*\n\n_Próximamente disponible_ 🚧\n\nVolviendo al menú...`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'Markdown' });
    setTimeout(() => { const { mostrarHub } = require('./utils/hubMenu'); mostrarHub(bot, chatId, 'de nuevo'); }, 1500);
    return;
  }

  if (data === 'hub_domicilios') {
    iniciarFlujoDomicilios(bot, chatId, estadoUsuario);
    return;
  }

  if (data === 'hub_supermercado') {
    estadoUsuario[chatId] = { negocio: 'supermercado' };
    bot.editMessageText(`🛒 *Supermercado*\n\n_Próximamente disponible_ 🚧`, { chat_id: chatId, message_id: msgId, parse_mode: 'Markdown' });
    return;
  }

  // ── Domicilios — agregar más productos ────────────────────
  if (data === 'dom_agregar_mas') {
    estadoUsuario[chatId].paso = 'pedir_productos';
    bot.editMessageText(`➕ *Escribe los productos adicionales:*\n_Ej: 2 leches, 1 chocolate_ 💕`,
      { chat_id: chatId, message_id: msgId, parse_mode: 'Markdown' });
    return;
  }

  // ── Domicilios — limpiar carrito ──────────────────────────
  if (data === 'dom_limpiar') {
    estadoUsuario[chatId].carrito = [];
    estadoUsuario[chatId].paso    = 'pedir_productos';
    bot.editMessageText(`🗑️ *Carrito limpiado.*\n\nEscribe tu pedido de nuevo 💕`, { chat_id: chatId, message_id: msgId, parse_mode: 'Markdown' });
    return;
  }

  // ── Domicilios — confirmar → pedir pago ───────────────────
  if (data === 'dom_confirmar') {
    const carrito = estadoUsuario[chatId]?.carrito || [];
    if (carrito.length === 0) { bot.answerCallbackQuery(query.id, { text: '⚠️ El carrito está vacío.', show_alert: true }); return; }
    estadoUsuario[chatId].paso = 'elegir_pago';
    pedirFormaPago(bot, chatId);
    return;
  }

  // ── Domicilios — forma de pago ────────────────────────────
  if (data.startsWith('dom_pago_')) {
    if (data === 'dom_pago_transferencia') {
      estadoUsuario[chatId].formaPago = '📲 TRANSFERENCIA';
      estadoUsuario[chatId].paso      = 'esperando_comprobante';
      mostrarDatosCuenta(bot, chatId);
      return;
    }
    estadoUsuario[chatId].formaPago = '💵 EFECTIVO';
    estadoUsuario[chatId].paso      = 'pedir_nombre_dom';
    bot.sendMessage(chatId,
      `💵 *PAGO EN EFECTIVO*\n\nPerfecto, necesito tus datos de entrega 💕\n\n👤 ¿Cuál es tu *nombre completo*?`,
      { parse_mode: 'Markdown' }
    );
    return;
  }

  // ── Domicilios — enviar pedido (FACTURA) ──────────────────
  if (data === 'dom_enviar_pedido') {
    const e = estadoUsuario[chatId];
    if (!e?.nombre || !e?.telefono || !e?.direccion || !e?.carrito?.length) {
      bot.answerCallbackQuery(query.id, { text: '⚠️ Faltan datos del pedido.', show_alert: true }); return;
    }

    try {
      await bot.editMessageText('⏳ Enviando tu pedido...', { chat_id: chatId, message_id: msgId });

      const total    = calcularTotalCarrito(e.carrito);
      const idPedido = `P${Date.now().toString().slice(-6)}`;
      const fecha    = new Date();
      const fechaStr = fecha.toLocaleDateString('es-CO');
      const horaStr  = fecha.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });

      // Preparar filas — estructura A hasta O
      // A=ID  B=NOMBRE  C=TEL  D=PAGO  E=ESTADO  F=IMAGEN
      // G=PRODUCTO  H=MARCA  I=CANT  J=V/U  K=V/TOTAL
      // L=DIRECCION  M=HORA  N=FECHA  O=TOTAL
      // Primera fila: tiene ID + todos los datos del cliente + primer producto
      // Filas adicionales: A vacío, datos del cliente repetidos B-F, producto en G-K
      const filas = [];
      e.carrito.forEach((item, index) => {
        const { cant, nombre, marca, precio } = extraerItem(item);
        const precioUnitario = precio;
        const precioTotal    = cant * precio;

        if (index === 0) {
          filas.push([
            idPedido,               // A: ID_PEDIDO (solo en primera fila)
            e.nombre,               // B: NOMBRE CLIENTE
            e.telefono,             // C: TELEFONO
            e.formaPago,            // D: METODO DE PAGO
            'PENDIENTE',            // E: ESTADO
            e.urlComprobante || '', // F: IMAGEN TRANSFERENCIA
            nombre,                 // G: PRODUCTO
            marca,                  // H: MARCA
            cant,                   // I: CANTIDAD
            precioUnitario,         // J: V/U
            precioTotal,            // K: V/TOTAL
            e.direccion,            // L: DIRECCION
            horaStr,                // M: HORA
            fechaStr,               // N: FECHA
            total                   // O: TOTAL
          ]);
        } else {
          // Filas adicionales: solo producto en G-K, todo lo demás vacío
          filas.push([
            '', // A
            '', // B
            '', // C
            '', // D
            '', // E
            '', // F
            nombre,         // G: PRODUCTO
            marca,          // H: MARCA
            cant,           // I: CANTIDAD
            precioUnitario, // J: V/U
            precioTotal,    // K: V/TOTAL
            '', // L
            '', // M
            '', // N
            ''  // O
          ]);
        }
      });

            await sheets.spreadsheets.values.append({
        spreadsheetId: DOMICILIOS_CONFIG.spreadsheetId,
        range: `${DOMICILIOS_CONFIG.sheetName}!A:O`,
        valueInputOption: 'RAW',
        resource: { values: filas }
      });

      // Mensaje al cliente
      const lineasCliente    = formatearCarritoTexto(e.carrito);
      const comprobanteLinea = e.urlComprobante ? `📎 [Ver comprobante](${e.urlComprobante})\n` : '';

      bot.sendMessage(chatId,
        `✅ *¡PEDIDO ENVIADO!*\n` +
        `┌──────────────────────────\n` +
        `│ 🆔 Pedido *#${idPedido}*\n` +
        `│ 📍 ${e.direccion}\n` +
        `│ 💳 ${e.formaPago}\n` +
        comprobanteLinea +
        `├──────────────────────────\n` +
        `│ 🛍 *Productos:*\n` +
        lineasCliente.split('\n').map(l => `│ ${l}`).join('\n') + '\n' +
        `├──────────────────────────\n` +
        `│ 💰 *$${total.toLocaleString()} COP*\n` +
        `└──────────────────────────\n\n` +
        `⏱ Tiempo estimado: *30-45 min*\n📞 Te contactaremos pronto 💕`,
        { parse_mode: 'Markdown', disable_web_page_preview: true,
          reply_markup: { inline_keyboard: [
            [{ text: '🛵 Hacer otro pedido', callback_data: 'hub_domicilios' }],
            [{ text: '◀️ Volver a comercios', callback_data: 'volver_hub'    }]
          ]}
        }
      );

      estadoUsuario[chatId] = { negocio: 'domicilios' };

    } catch (err) {
      console.error('Error al guardar pedido:', err.message);
      bot.sendMessage(chatId, `⚠️ Error al enviar. Contáctanos: 📱 ${DOMICILIOS_CONFIG.telefono} 💕`, { parse_mode: 'Markdown' });
    }
    return;
  }

  // ── Domicilios — editar ───────────────────────────────────
  if (data === 'dom_editar') {
    estadoUsuario[chatId].carrito = [];
    estadoUsuario[chatId].paso    = 'pedir_productos';
    bot.editMessageText(`✏️ *Editando pedido*\nEscribe los productos de nuevo 💕`, { chat_id: chatId, message_id: msgId, parse_mode: 'Markdown' });
    return;
  }

  // ── Domicilios — entregado / cancelado (admin) ────────────
  if (data.startsWith('dom_entregado_')) {
    if (!esAdmin(chatId)) return;
    const idPedido = data.replace('dom_entregado_', '');
    await actualizarEstadoPedido(idPedido, 'ENTREGADO');
    bot.editMessageReplyMarkup(
      { inline_keyboard: [[ { text: '✅ ENTREGADO ✔', callback_data: 'noop' } ]] },
      { chat_id: chatId, message_id: msgId }
    );
    return;
  }

  if (data.startsWith('dom_cancelado_')) {
    if (!esAdmin(chatId)) return;
    const idPedido = data.replace('dom_cancelado_', '');
    await actualizarEstadoPedido(idPedido, 'CANCELADO');
    bot.editMessageReplyMarkup(
      { inline_keyboard: [[ { text: '❌ CANCELADO ✔', callback_data: 'noop' } ]] },
      { chat_id: chatId, message_id: msgId }
    );
    return;
  }

  // ── Domicilios — cancelar pedido (cliente) ────────────────
  if (data === 'dom_cancelar') {
    estadoUsuario[chatId] = { negocio: 'domicilios' };
    bot.editMessageText(`❌ *Pedido cancelado.*\n\nEscribe /start para volver al menú 💕`, { chat_id: chatId, message_id: msgId, parse_mode: 'Markdown' });
    return;
  }

  // ── El resto de callbacks SPA va aquí (sin cambios) ───────
});

// ═══════════════════════════════════════════════════════════
// MENÚ PRINCIPAL (SPA)
// ═══════════════════════════════════════════════════════════
const GRACIAS          = ['gracias','muchas gracias','thank','merci','grax','gracias!'];
const PALABRAS_AGENDAR = ['agendar','reservar','quiero cita','pedir cita','turno','appointment'];
const respuestasGracias = [
  '🌸 ¡Con mucho gusto! Siempre a tu servicio 💕',
  '✨ ¡Para ti lo que sea! Vuelve pronto 🌺',
  '💕 ¡Gracias a ti por elegirnos! 🌸'
];

const menuPrincipal = {
  reply_markup: {
    keyboard: [
      ['📅 Agendar Cita', '📋 Mis Citas'],
      ['🎁 Combos & Paquetes', '⭐ Mis Puntos'],
      ['📍 Ubicación', '📞 Contacto'],
      ['❓ Preguntas Frecuentes', '🔄 Cambiar Sede']
    ],
    resize_keyboard: true
  }
};

// ═══════════════════════════════════════════════════════════
// MENSAJES DE TEXTO
// ═══════════════════════════════════════════════════════════
bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const texto  = msg.text;
  const nombre = msg.from.first_name;
  const estado = estadoUsuario[chatId];

  if (!texto || texto.startsWith('/')) return;

  const menuOpciones = ['📅 Agendar Cita','📋 Mis Citas','🎁 Combos & Paquetes','⭐ Mis Puntos','❓ Preguntas Frecuentes','📍 Ubicación','📞 Contacto','🔄 Cambiar Sede'];
  if (menuOpciones.includes(texto)) return;

  const tLow = texto.toLowerCase();

  // ── Flujo Domicilios ──────────────────────────────────────
  if (estado?.negocio === 'domicilios') {
    if (tLow === 'catálogo' || tLow === 'catalogo') { mostrarCatalogo(bot, chatId); return; }

    if (estado?.paso === 'pedir_productos') {
      await procesarTextoProductos(bot, chatId, texto, estadoUsuario);
      return;
    }

    if (estado?.paso === 'pedir_nombre_dom') {
      if (texto.trim().length < 3) { bot.sendMessage(chatId, '⚠️ Por favor escribe tu nombre completo 💕'); return; }
      estadoUsuario[chatId].nombre = texto.trim();
      estadoUsuario[chatId].paso   = 'pedir_telefono_dom';
      bot.sendMessage(chatId, `📱 ¿Cuál es tu número de teléfono?\n_Ej: 300 123 4567_ 💕`, { parse_mode: 'Markdown' }); return;
    }

    if (estado?.paso === 'pedir_telefono_dom') {
      if (!validarTelefono(texto)) { bot.sendMessage(chatId, '⚠️ Número inválido. Ej: 300 123 4567 💕'); return; }
      estadoUsuario[chatId].telefono = texto.trim();
      estadoUsuario[chatId].paso     = 'pedir_direccion_dom';
      bot.sendMessage(chatId, `📍 ¿Cuál es la *dirección de entrega*?\n_Ej: Cra 45 #12-30, Apto 301, Barrio El Centro_ 💕`, { parse_mode: 'Markdown' }); return;
    }

    if (estado?.paso === 'pedir_direccion_dom') {
      if (texto.trim().length < 5) { bot.sendMessage(chatId, '⚠️ Por favor escribe la dirección completa 💕'); return; }
      estadoUsuario[chatId].direccion = texto.trim();
      estadoUsuario[chatId].paso      = 'confirmar_pedido_dom';

      const e = estadoUsuario[chatId];
      const total = calcularTotalCarrito(e.carrito);
      const lineasCarrito = formatearCarritoTexto(e.carrito);
      const urlLinea = e.urlComprobante ? `│ 📎 [Ver comprobante](${e.urlComprobante})\n` : '';

      bot.sendMessage(chatId,
        `┌──────────────────────────┐\n│ 🛵 *RESUMEN DE TU PEDIDO*\n├──────────────────────────┤\n` +
        `│ 👤 *${e.nombre}*\n│ 📱 ${e.telefono}\n│ 📍 ${e.direccion}\n│ 💳 ${e.formaPago}\n` +
        urlLinea +
        `├──────────────────────────┤\n` +
        lineasCarrito.split('\n').map(l => `│ ${l}`).join('\n') + '\n' +
        `├──────────────────────────┤\n│ 💰 TOTAL: *$${total.toLocaleString()} COP*\n└──────────────────────────┘\n\n_¿Todo correcto?_ 👇`,
        { parse_mode: 'Markdown', disable_web_page_preview: true,
          reply_markup: { inline_keyboard: [
            [{ text: '✅ Confirmar pedido', callback_data: 'dom_enviar_pedido' }],
            [{ text: '✏️ Editar productos',  callback_data: 'dom_editar'        }],
            [{ text: '❌ Cancelar',          callback_data: 'dom_cancelar'      }]
          ]}
        }
      );
      return;
    }

    if (estado?.paso === 'esperando_comprobante') {
      bot.sendMessage(chatId,
        `📸 *Por favor envía una foto del comprobante de transferencia* 💕\n\n_Si prefieres pagar en efectivo, elige esa opción._`,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    bot.sendMessage(chatId, `💕 Usa los botones del menú o escribe "catálogo" para ver productos.`, { parse_mode: 'Markdown' });
    return;
  }

  // ── Respuestas generales (SPA) ────────────────────────────
  if (GRACIAS.some(g => tLow.includes(g))) { bot.sendMessage(chatId, respuestasGracias[Math.floor(Math.random()*respuestasGracias.length)], menuPrincipal); return; }
  if (PALABRAS_AGENDAR.some(p => tLow.includes(p))) {
    const sede = getSede(chatId);
    if (!sede) { mostrarSeleccionSede(chatId); return; }
    estadoUsuario[chatId] = { sedeId: sede.id, paso: 'elegir_servicio' };
    bot.sendMessage(chatId, `🌸 *¿Qué servicio deseas en ${sede.nombre}?*`, { parse_mode: 'Markdown', reply_markup: { inline_keyboard: construirBotonesServicios() } }); return;
  }
  if (['hola','hi','buenas','buenos','hey','saludos'].some(s => tLow.includes(s))) {
    const sede = getSede(chatId);
    bot.sendMessage(chatId, `🌸 *¡Hola ${nombre}!* ¿En qué te puedo ayudar? 💕\n\n${sede?`Estás en *${sede.nombre}*`:'Elige tu sede para comenzar 👇'}`, { parse_mode: 'Markdown', ...menuPrincipal }); return;
  }
  bot.sendMessage(chatId, `💕 Hola ${nombre}, no entendí tu mensaje.\nEscribe *agendar* o usa el menú 🌸`, { parse_mode: 'Markdown', ...menuPrincipal });
});

// ═══════════════════════════════════════════════════════════
// CRON — Recordatorios y agenda diaria
// ═══════════════════════════════════════════════════════════
cron.schedule('*/5 * * * *', async () => {
  const ahora = new Date();
  for (const sede of SEDES) {
    try {
      const citas = await leerCitas(sede.spreadsheetId, SHEET_CITAS(sede));
      for (let i = 0; i < citas.length; i++) {
        const c = citas[i];
        if (c[7] !== 'confirmada') continue;
        let fechaCita;
        try { fechaCita = parsearFechaCita(c[5], c[6]); } catch(e) { continue; }
        const difMin = (fechaCita - ahora) / 60000;
        const prof   = sede.profesionales.find(p => String(p.id) === String(c[9]));

        if (c[10] !== 'Si' && difMin > 23*60 - 5 && difMin <= 24*60 + 5) {
          await bot.sendMessage(c[1],
            `🌸 *¡Mañana es tu cita!* 💕\n\nHola *${c[2]}*! 👋\n\n${c[4]}\n` +
            `${prof ? `${prof.emoji} Con: *${prof.nombre}*\n` : ''}📅 ${c[5]}  ·  ⏰ ${c[6]}\n📍 ${sede.nombre}\n\n_Cancelar desde *📋 Mis Citas*_`,
            { parse_mode: 'Markdown' }
          ).catch(() => {});
          await actualizarCita(sede.spreadsheetId, SHEET_CITAS(sede), i + 2, 'K', 'Si');
        }

        if (c[8] !== 'Si' && difMin > 55 && difMin <= 65) {
          await bot.sendMessage(c[1],
            `⏰ *¡Tu cita es en 1 hora!* 🌸\n\nHola *${c[2]}*! 👋\n\n${c[4]}\n` +
            `${prof ? `${prof.emoji} Con: *${prof.nombre}*\n` : ''}📅 ${c[5]}  ·  ⏰ ${c[6]}\n` +
            `[📍 ${sede.direccion}](https://maps.google.com/?q=${sede.lat},${sede.lng})\n\n_¡Te esperamos!_ 💕`,
            { parse_mode: 'Markdown' }
          ).catch(() => {});
          await actualizarCita(sede.spreadsheetId, SHEET_CITAS(sede), i + 2, 'I', 'Si');
        }

        if (c[11] !== 'Si' && difMin < -24*60 && difMin > -25*60) {
          await bot.sendMessage(c[1],
            `🌸 *¡Gracias por visitarnos!*\n\nHola *${c[2]}*! Esperamos que hayas disfrutado tu ${c[4]} 💅\n\n⭐ *¿Cómo te pareció el servicio?*`,
            { parse_mode: 'Markdown', reply_markup: { inline_keyboard: [[
              { text: '⭐',         callback_data: 'reseña_1' },
              { text: '⭐⭐',       callback_data: 'reseña_2' },
              { text: '⭐⭐⭐',     callback_data: 'reseña_3' },
              { text: '⭐⭐⭐⭐',   callback_data: 'reseña_4' },
              { text: '⭐⭐⭐⭐⭐', callback_data: 'reseña_5' },
            ]]} }
          ).catch(() => {});
          if (!estadoUsuario[c[1]]) estadoUsuario[c[1]] = { sedeId: sede.id };
          estadoUsuario[c[1]].ultimoServicio = c[4];
          estadoUsuario[c[1]].ultimoProf     = prof ? `${prof.emoji} ${prof.nombre}` : '';
          estadoUsuario[c[1]].nombre         = c[2];
          await actualizarCita(sede.spreadsheetId, SHEET_CITAS(sede), i + 2, 'L', 'Si');
        }
      }
    } catch (e) { console.error(`❌ Cron ${sede.nombre}:`, e.message); }
  }
});

cron.schedule('0 8 * * 1-6', async () => {
  const hoy = fechaHoyStr();
  for (const sede of SEDES) {
    if (!sede.adminChatId) continue;
    try {
      const citas = await leerCitas(sede.spreadsheetId, SHEET_CITAS(sede));
      const hoy_c = citas.filter(c => c[5] === hoy && c[7] === 'confirmada')
        .sort((a,b) => { try { return parsearFechaCita(a[5],a[6]) - parsearFechaCita(b[5],b[6]); } catch(e) { return 0; } });
      const ingresos = hoy_c.reduce((acc, c) => acc + getPrecioServicio(c[4]), 0);
      if (hoy_c.length === 0) {
        bot.sendMessage(String(sede.adminChatId), `📅 *Agenda ${hoy} — ${sede.nombre}*\n\n_Sin citas programadas hoy_ 🌸`, { parse_mode: 'Markdown' }).catch(() => {});
        continue;
      }
      let texto = `📅 *Agenda ${hoy} — ${sede.nombre}*\n───────────────────\n📊 *${hoy_c.length} citas  ·  💰 ~$${ingresos.toLocaleString()}*\n───────────────────\n`;
      hoy_c.forEach((c, idx) => {
        const prof = sede.profesionales.find(p => String(p.id) === String(c[9]));
        texto += `\n*${idx+1}.* ⏰ ${c[6]}\n👤 ${c[2]}  📱 ${c[3]}\n${c[4]}\n${prof ? `${prof.emoji} ${prof.nombre}\n` : ''}`;
      });
      bot.sendMessage(String(sede.adminChatId), texto, { parse_mode: 'Markdown' }).catch(() => {});
    } catch (e) { console.error(`❌ Agenda ${sede.nombre}:`, e.message); }
  }
});

cron.schedule('0 10 * * *', async () => {
  const hoy  = new Date();
  const diaM = `${String(hoy.getDate()).padStart(2,'0')}/${String(hoy.getMonth()+1).padStart(2,'0')}`;
  for (const sede of SEDES) {
    try {
      const res = await sheets.spreadsheets.values.get({ spreadsheetId: sede.spreadsheetId, range: `${SHEET_PERFILES(sede)}!A2:G` }).catch(() => null);
      if (!res) continue;
      const perfiles = res.data.values || [];
      for (const p of perfiles) {
        const cumple = p[2] || '';
        if (cumple.startsWith(diaM) && p[6]) {
          bot.sendMessage(String(p[6]),
            `🎂 *¡Feliz Cumpleaños, ${p[0] || 'hermosa'}!* 🎉\n\n🌸 En Amate Spa te regalamos un *20% de descuento* en tu próxima cita 💕\n\nVálido solo hoy — menciona tu cumpleaños al llegar 🎁\n\n_¡Que lo disfrutes!_ 🌺`,
            { parse_mode: 'Markdown', ...menuPrincipal }
          ).catch(() => {});
        }
      }
    } catch (e) { console.error(`❌ Cumpleaños ${sede.nombre}:`, e.message); }
  }
});