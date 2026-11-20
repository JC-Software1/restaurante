// Estadísticas de reportes calculadas en el servidor.
// Port fiel de la lógica que antes corría en reportes.html para que el navegador
// reciba solo totales/gráficos/ranking (JSON pequeño) en vez de todos los pedidos.

// Meses cortos en español (idénticos a toLocaleDateString('es-ES', {month:'short'}))
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

function getWeek(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 4 - (d.getDay() || 7));
  const yearStart = new Date(d.getFullYear(), 0, 1);
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return { year: d.getFullYear(), week: weekNo };
}

function getStartOfWeek(date) {
  const d = new Date(date);
  const day = d.getDay() || 7;
  if (day !== 1) d.setHours(-24 * (day - 1));
  const dd = String(d.getDate()).padStart(2, '0');
  return `${dd} ${MESES_CORTOS[d.getMonth()]}`;
}

/**
 * @param {Object} params
 * @param {Array} params.orders - Pedidos del período actual ya filtrados
 *   (fecha + estado + producto) y con items normalizados (productoInfo).
 * @param {Array} params.prevOrders - TODOS los pedidos del restaurante dentro de la
 *   ventana del período anterior (sin filtro de estado/producto). Solo si hay fechas.
 * @param {Date|null} params.desde - Inicio del período (instante).
 * @param {Date|null} params.hasta - Fin del período (instante).
 */
function computeReportStats({ orders = [], prevOrders = [], desde = null, hasta = null }) {
  const nonCancel = orders.filter(o => o.estado !== 'cancelado');

  // ===== Totales (mismas fórmulas que updateStatistics del cliente) =====
  const totalPedidos = orders.length;
  const totalIngresos = nonCancel.reduce((sum, o) => sum + Number(o.total || 0), 0);
  const totalProductos = nonCancel.reduce((sum, o) =>
    sum + o.items.reduce((itemSum, item) => itemSum + Number(item.cantidad || 0), 0), 0);
  const ticketPromedio = totalPedidos > 0 ? totalIngresos / totalPedidos : 0;
  const pedidosTransferencia = nonCancel.filter(o => o.metodoPago === 'transferencia');
  const totalTransferencias = pedidosTransferencia.reduce((sum, o) => sum + Number(o.total || 0), 0);

  // ===== Cambios vs período anterior + comparación (solo con ambas fechas) =====
  let cambios = null;
  let comparacion = null;

  if (desde && hasta) {
    // Ventana A: la del "vs período anterior" de las tarjetas
    const periodDays = Math.ceil((hasta - desde) / (1000 * 60 * 60 * 24)) + 1;
    const prevStartA = new Date(desde.getTime());
    prevStartA.setDate(prevStartA.getDate() - periodDays);
    const prevEndA = new Date(desde.getTime());
    prevEndA.setDate(prevEndA.getDate() - 1);

    const previousOrders = prevOrders.filter(order => {
      const orderDate = new Date(order.createdAt);
      return orderDate >= prevStartA && orderDate <= prevEndA;
    });

    const previousTotal = previousOrders
      .filter(o => o.estado !== 'cancelado')
      .reduce((sum, o) => sum + Number(o.total || 0), 0);

    cambios = {
      ingresos: previousTotal > 0
        ? (((totalIngresos - previousTotal) / previousTotal) * 100).toFixed(1)
        : 0,
      pedidos: previousOrders.length > 0
        ? (((totalPedidos - previousOrders.length) / previousOrders.length) * 100).toFixed(1)
        : 0
    };

    // Ventana B: la del gráfico de comparación (distinta a la A, tal como en el cliente)
    const periodDiff = hasta - desde;
    const prevDesde = new Date(desde.getTime() - periodDiff - 1000);
    const prevHasta = new Date(desde.getTime() - 1000);

    const prevTotal = prevOrders.filter(order => {
      const d = new Date(order.createdAt);
      return d >= prevDesde && d <= prevHasta && order.estado !== 'cancelado';
    }).reduce((sum, o) => sum + Number(o.total || 0), 0);

    comparacion = { anterior: prevTotal, actual: totalIngresos };
  }

  // ===== Ventas por semana (gráfico de líneas) =====
  const salesByWeek = {};
  nonCancel.forEach(order => {
    const date = new Date(order.createdAt);
    const weekInfo = getWeek(date);
    const weekKey = `${weekInfo.year}-W${weekInfo.week.toString().padStart(2, '0')}`;

    if (!salesByWeek[weekKey]) {
      salesByWeek[weekKey] = {
        total: 0,
        label: `Sem ${weekInfo.week} (${getStartOfWeek(date)})`
      };
    }
    salesByWeek[weekKey].total += Number(order.total || 0);
  });

  const sortedWeeks = Object.keys(salesByWeek).sort();
  const diario = sortedWeeks.map(wk => salesByWeek[wk].total);
  let runningTotal = 0;
  const ventasPorSemana = {
    labels: sortedWeeks.map(wk => salesByWeek[wk].label),
    diario,
    acumulado: diario.map(value => { runningTotal += value; return runningTotal; })
  };

  // ===== Categorías (dona) =====
  const categoryStats = {};
  nonCancel.forEach(order => {
    order.items.forEach(item => {
      const cat = (item.productoInfo && item.productoInfo.categoria) ||
                  (item.producto && item.producto.categoria) ||
                  item.categoriaProducto || 'Sin Categoría';
      categoryStats[cat] = (categoryStats[cat] || 0) + (Number(item.precio || 0) * Number(item.cantidad || 0));
    });
  });
  const categoriasLabels = Object.keys(categoryStats);
  const categorias = {
    labels: categoriasLabels,
    montos: categoriasLabels.map(l => categoryStats[l])
  };

  // ===== Ranking de productos (Top 3 y modal completo) =====
  const productStats = {};
  nonCancel.forEach(order => {
    order.items.forEach(item => {
      const pid = (item.producto ? String(item.producto) : null) ||
                  (item.productoInfo && item.productoInfo._id) ||
                  item.nombreProducto || 'deleted';

      if (!productStats[pid]) {
        productStats[pid] = {
          nombre: (item.productoInfo && item.productoInfo.nombre) ||
                  (item.producto && item.producto.nombre) ||
                  item.nombreProducto || 'Producto',
          categoria: (item.productoInfo && item.productoInfo.categoria) ||
                     (item.producto && item.producto.categoria) ||
                     item.categoriaProducto || 'Categoría',
          cantidadTotal: 0,
          ingresosTotales: 0
        };
      }
      productStats[pid].cantidadTotal += Number(item.cantidad || 0);
      productStats[pid].ingresosTotales += (Number(item.precio || 0) * Number(item.cantidad || 0));
    });
  });

  const ranking = Object.values(productStats)
    .sort((a, b) => b.cantidadTotal - a.cantidadTotal);

  return {
    totalRegistros: totalPedidos,
    totales: {
      totalPedidos,
      totalIngresos,
      totalProductos,
      ticketPromedio,
      totalTransferencias,
      pedidosTransferenciaCount: pedidosTransferencia.length
    },
    cambios,
    comparacion,
    ventasPorSemana,
    categorias,
    ranking
  };
}

// Rango de fechas de una ventana [desde, hasta] para la ventana anterior (paralelo a las ventanas A y B)
function ventanaAnterior(desde, hasta) {
  if (!desde || !hasta) return null;
  const periodDays = Math.ceil((hasta - desde) / (1000 * 60 * 60 * 24)) + 1;
  const a1 = new Date(desde.getTime());
  a1.setDate(a1.getDate() - periodDays);
  const b1 = new Date(desde.getTime());
  b1.setDate(b1.getDate() - 1);
  const periodDiff = hasta - desde;
  const a2 = new Date(desde.getTime() - periodDiff - 1000);
  const b2 = new Date(desde.getTime() - 1000);
  return {
    start: new Date(Math.min(a1.getTime(), a2.getTime())),
    end: new Date(Math.max(b1.getTime(), b2.getTime()))
  };
}

module.exports = { computeReportStats, ventanaAnterior, getWeek, getStartOfWeek };
