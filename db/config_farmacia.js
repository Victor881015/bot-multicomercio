module.exports = {
  nombre:        'Farmacia',
  emoji:         '💊',
  
  adminChatId:   7701982048,                        // ← Telegram ID del admin

  sedes: [
    {
      id:            'farma_expertos',
      nombre:        'Droguería Farma Expertos',
      telefono:      '+57 3163090049',  // ← Teléfono de esta sede
      spreadsheetId: '1-pX8D71WTt9e8SYPHt_gVxBRvbjBUyDqb5XWRRPGUUU',                  // ← ID del Google Sheet de esta sede
      sheetPedidos:  'Pedidos_expertos',           // ← Nombre de la hoja de pedidos
      sheetCatalogo: 'Catalogo',          // ← Nombre de la hoja del catálogo
      horario:       'Lun-Sáb 8AM-9PM',
      zonaCobertura: 'Copacabana y área metropolitana',
    },
    {
      id:            'central',
      nombre:        'Droguería Central',
      telefono:      '57 3163090049',  // ← Teléfono de esta sede
      spreadsheetId: '1-pX8D71WTt9e8SYPHt_gVxBRvbjBUyDqb5XWRRPGUUU',                  // ← ID del Google Sheet de esta sede
      sheetPedidos:  'Pedidos_central',           // ← Nombre de la hoja de pedidos
      sheetCatalogo: 'Catalogo',          // ← Nombre de la hoja del catálogo
      horario:       'Lun-Dom 7AM-10PM',
      zonaCobertura: 'Copacabana y área metropolitana',
    },
  ],
};