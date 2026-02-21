// utils/hubMenu.js
// Punto de entrada del Bot Intelligence — selector de negocio

const mostrarHub = (bot, chatId, nombre) => {
  bot.sendMessage(chatId,
    `🤖 *Bienvenido a Nuestro Sistema Intelligence*\n\n` +
    `Hola *${nombre}* 👋\n\n` +
    `¿A cuál de nuestros servicios deseas acceder?`,
    {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '💆 Amate Spa',        callback_data: 'hub_spa'          }],
          [{ text: '✂️ Barbería Kronos',  callback_data: 'hub_barberia'     }],
          [{ text: '🛵 Domicilios Will',  callback_data: 'hub_domicilios'   }],
          [{ text: '🛒 Farmacias',     callback_data: 'hub_farmacia' }],
        ]
      }
    }
  );
};

module.exports = { mostrarHub };