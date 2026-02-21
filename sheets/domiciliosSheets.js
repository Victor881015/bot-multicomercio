const escribirPedidoSheet = async (sheets, spreadsheetId, sheetName, pedido) => {
  try {
    const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${sheetName}!A:A` });
    const filas = res.data.values || [];
    const ids = filas.map(f => parseInt(f[0])).filter(n => !isNaN(n));
    const idPedido = ids.length > 0 ? Math.max(...ids) + 1 : 1;
    const filaInicio = filas.length + 1;
    let total = 0;
    const rows = [
      ['ID_DOMICILIO', 'CLIENTE', 'CONTACTO', 'PAGO', 'ESTADO'],
      [idPedido, pedido.nombre.toUpperCase(), pedido.telefono, pedido.formaPago.toUpperCase(), 'PENDIENTE'],
      ['PRODUCTOS', 'MARCA', 'CANTIDAD', 'V/U', 'V/T'],
    ];
    for (const item of pedido.carrito) {
      const vt = item.producto.precio * item.cantidad;
      total += vt;
      rows.push([item.producto.nombre, item.producto.marca, item.cantidad, `$${item.producto.precio.toLocaleString()}`, `$${vt.toLocaleString()}`]);
    }
    rows.push(['', '', '', 'TOTAL', `$${total.toLocaleString()}`]);
    rows.push([`Dirección: ${pedido.direccion}`, '', '', `Fecha: ${new Date().toLocaleDateString('es-CO')}`, `Hora: ${new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}`]);
    rows.push(['', '', '', '', '']);
    await sheets.spreadsheets.values.update({
      spreadsheetId, range: `${sheetName}!A${filaInicio}`,
      valueInputOption: 'RAW', resource: { values: rows }
    });
    console.log(`✅ Pedido #${idPedido} guardado en fila ${filaInicio}`);
    return { idPedido, filaInicio, totalFilas: rows.length };
  } catch (e) { console.error('❌ escribirPedidoSheet:', e.message); throw e; }
};

const actualizarEstadoPedido = async (sheets, spreadsheetId, sheetName, filaInicio, nuevoEstado) => {
  try {
    await sheets.spreadsheets.values.update({
      spreadsheetId, range: `${sheetName}!E${filaInicio + 1}`,
      valueInputOption: 'RAW', resource: { values: [[nuevoEstado]] }
    });
    return true;
  } catch (e) { console.error('❌ actualizarEstadoPedido:', e.message); return false; }
};

const leerPedidosPendientes = async (sheets, spreadsheetId, sheetName) => {
  try {
    const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${sheetName}!A:E` });
    const filas = res.data.values || [];
    const pendientes = [];
    for (let i = 0; i < filas.length; i++) {
      if (parseInt(filas[i][0]) && filas[i][4] === 'PENDIENTE') {
        pendientes.push({ fila: i + 1, id: filas[i][0], cliente: filas[i][1], contacto: filas[i][2], pago: filas[i][3] });
      }
    }
    return pendientes;
  } catch (e) { return []; }
};

module.exports = { escribirPedidoSheet, actualizarEstadoPedido, leerPedidosPendientes };
