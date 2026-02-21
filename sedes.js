// 🌸 sedes.js — Configuración de todas las sedes Amate Spa
// ═══════════════════════════════════════════════════════════
// Cada sede tiene:
//   - spreadsheetId  → su propio Google Sheet
//   - adminChatId    → Telegram ID del admin/dueño de esa sede
//   - profesionales  → equipo propio
//   - lat/lng        → para enviar ubicación exacta

module.exports = [
  {
    id:            1,
    nombre:        'Amate Spa — Centro',
    emoji:         '🏛️',
    direccion:     'Calle 45 #23-10, Barrio Centro',
    telefono:      '+57 300 111 0001',
    horario:       'Lun-Vie 9AM-7PM | Sáb 10AM-4PM',
    lat:           6.2518,
    lng:           -75.5636,
    spreadsheetId: '1lNNKJ27Cc6udGDTpxjymYk7WvwMvCmhSxXuOQDSg_PA',          // ← reemplaza con tu ID real
    sheetName:     'Sede_Centro',
    adminChatId:   7701982048,                        // ← Telegram ID del admin
    profesionales: [
      { id: 1, emoji: '👩',   nombre: 'Valentina',  especialidades: [1,2,5],    horario: 'Lun–Vie', rol: 'Nail & Depilación'  },
      { id: 2, emoji: '👩‍🦰', nombre: 'Daniela',   especialidades: [1,2,3,4],  horario: 'Lun–Sáb', rol: 'Cabello & Color'    },
      { id: 3, emoji: '👩‍🦳', nombre: 'Marcela',   especialidades: [6,7,8],    horario: 'Mar–Sáb', rol: 'Spa & Estética'     },
      { id: 4, emoji: '👩‍🦱', nombre: 'Alejandra', especialidades: [3,4,5,8],  horario: 'Lun–Vie', rol: 'Estilismo & Make-up'},
    ],
  },

  {
    id:            2,
    nombre:        'Amate Spa — El Poblado',
    emoji:         '🌿',
    direccion:     'Carrera 35 #8A-55, El Poblado',
    telefono:      '+57 300 111 0002',
    horario:       'Lun-Sáb 9AM-8PM',
    lat:           6.2086,
    lng:           -75.5659,
    spreadsheetId: '1lNNKJ27Cc6udGDTpxjymYk7WvwMvCmhSxXuOQDSg_PA',
    sheetName:     'Sede_Poblado',
    adminChatId:   7701982048,
    profesionales: [
      { id: 1, emoji: '👩',   nombre: 'Laura',      especialidades: [1,2,5],    horario: 'Lun–Vie', rol: 'Nail & Depilación'  },
      { id: 2, emoji: '👩‍🦰', nombre: 'Camila',    especialidades: [1,2,3,4],  horario: 'Lun–Sáb', rol: 'Cabello & Color'    },
      { id: 3, emoji: '👩‍🦳', nombre: 'Sofía',     especialidades: [6,7,8],    horario: 'Mar–Sáb', rol: 'Spa & Estética'     },
    ],
  },

  {
    id:            3,
    nombre:        'Amate Spa — Laureles',
    emoji:         '🌺',
    direccion:     'Circular 1 #74-12, Laureles',
    telefono:      '+57 300 111 0003',
    horario:       'Lun-Vie 9AM-7PM | Sáb 10AM-3PM',
    lat:           6.2492,
    lng:           -75.5955,
    spreadsheetId: '1lNNKJ27Cc6udGDTpxjymYk7WvwMvCmhSxXuOQDSg_PA',
    sheetName:     'Sede_Laureles',
    adminChatId:   7701982048,
    profesionales: [
      { id: 1, emoji: '👩',   nombre: 'Natalia',    especialidades: [1,2,5],    horario: 'Lun–Vie', rol: 'Nail & Depilación'  },
      { id: 2, emoji: '👩‍🦱', nombre: 'Paola',     especialidades: [3,4,5,8],  horario: 'Lun–Vie', rol: 'Estilismo & Make-up'},
      { id: 3, emoji: '👩‍🦳', nombre: 'Gloria',    especialidades: [6,7,8],    horario: 'Mar–Sáb', rol: 'Spa & Estética'     },
      { id: 4, emoji: '👩‍🦰', nombre: 'Andrea',    especialidades: [1,2,3,4],  horario: 'Lun–Sáb', rol: 'Cabello & Color'    },
    ],
  },

  // ── Agrega aquí hasta 15 sedes con el mismo formato ─────
  // {
  //   id:            4,
  //   nombre:        'Amate Spa — Envigado',
  //   emoji:         '✨',
  //   direccion:     '...',
  //   ...
  // },
];