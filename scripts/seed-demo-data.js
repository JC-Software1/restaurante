require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const Product = require('../models/Product');
const Alimento = require('../models/Alimento');
const Order = require('../models/order');
const Liquidacion = require('../models/liquidacion');
const Mesa = require('../models/Mesa');

const DEMO_EMAIL = 'demo@jcrt.demo';

const IMG = [
  'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1567620905732-2d1ec7ab7445?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1540189549336-e6e99c3679fe?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1565958011703-44f9829ba187?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1473093295043-cdd812d0e601?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1482049016688-2d3e1b311543?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1529042410759-befb1204b468?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1467003909585-2f8a72700288?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1432139555190-58524dae6a55?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1484723091739-30a097e8f929?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1497034825429-c343d7c6a68f?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1476224203421-9ac39bcb3327?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1455619452474-d2be8b1e70cd?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1498837167922-ddd27525d352?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1504754524776-8f4f37790ca0?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1525351484163-7529414344d8?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1600891964092-4316c288032e?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1551024506-0bccd828d307?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1551782450-a2132b4ba21d?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1593560708920-61dd98c46a4e?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1550547660-d9450f859349?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1571091718767-18b5b1457add?w=800&q=80&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1528735602780-2552fd46c7af?w=800&q=80&auto=format&fit=crop'
];

const platos = [
  ['Hamburguesa Clásica','Hamburguesas','Jugosa carne de res, queso, lechuga fresca, tomate y salsa de la casa.',18900],
  ['Hamburguesa Doble Queso','Hamburguesas','Doble carne, doble queso fundido y pepinillos crujientes.',24900],
  ['Pizza Margarita','Pizzas','Salsa de tomate artesanal, mozzarella fresca y albahaca.',28900],
  ['Pizza Pepperoni','Pizzas','Pepperoni premium, mozzarella y borde dorado al horno.',32900],
  ['Pasta Alfredo','Pastas','Pasta cremosa con salsa alfredo, parmesano y toque de ajo.',26900],
  ['Pasta Boloñesa','Pastas','Salsa boloñesa lenta con carne seleccionada y hierbas.',27900],
  ['Ensalada César','Ensaladas','Lechuga crocante, pollo a la plancha, crutones y aderezo césar.',21900],
  ['Ensalada Tropical','Ensaladas','Mix de hojas verdes, mango, aguacate y vinagreta cítrica.',22900],
  ['Lomo a la Plancha','Platos fuertes','Lomo tierno jugoso, acompañado de papa y ensalada fresca.',34900],
  ['Pechuga Gratinada','Platos fuertes','Pechuga de pollo bañada en salsa cremosa y queso gratinado.',31900],
  ['Salmón Grillado','Platos fuertes','Filete de salmón a la parrilla con vegetales salteados.',39900],
  ['Arroz con Pollo','Platos fuertes','Arroz sazonado con pollo desmechado y vegetales frescos.',23900],
  ['Bandeja Casera','Platos fuertes','Frijoles, arroz, carne, plátano maduro y ensalada.',25900],
  ['Tacos de Pollo','Mexicana','Tortillas suaves con pollo sazonado, pico de gallo y guacamole.',19900],
  ['Burrito Mixto','Mexicana','Burrito relleno de carne, frijoles, arroz y queso fundido.',22900],
  ['Nachos Supreme','Entradas','Nachos crujientes con queso, carne, jalapeños y crema.',17900],
  ['Arepa Rellena','Entradas','Arepa dorada rellena de pollo desmechado y queso.',12900],
  ['Empanadas x6','Entradas','Empanadas crocantes rellenas, acompañadas de ají casero.',14900],
  ['Sopa del Día','Sopas','Sopa casera preparada con ingredientes frescos del día.',11900],
  ['Ceviche de Camarón','Mariscos','Camarón fresco marinado en cítricos con cebolla morada.',33900],
  ['Arroz Marinero','Mariscos','Arroz con mix de mariscos, especias y toque costeño.',36900],
  ['Papas Criollas Especiales','Acompañamientos','Papas criollas doradas con salsa de la casa.',8900],
  ['Papas Francesas','Acompañamientos','Papas francesas crocantes por fuera y suaves por dentro.',7900],
  ['Club Sandwich','Sandwiches','Pan artesanal, pollo, jamón, queso, vegetales y papas.',21900],
  ['Wrap de Pollo','Sandwiches','Wrap relleno de pollo grillado, vegetales y salsa suave.',18900],
  ['Jugo Natural de Mango','Bebidas','Jugo natural refrescante preparado al momento.',7900],
  ['Limonada Natural','Bebidas','Limonada fresca y balanceada, ideal para acompañar.',6900],
  ['Malteada de Vainilla','Bebidas','Malteada cremosa con helado de vainilla.',12900],
  ['Brownie con Helado','Postres','Brownie tibio de chocolate con bola de helado artesanal.',13900],
  ['Cheesecake de Frutos Rojos','Postres','Cheesecake cremoso con salsa de frutos rojos.',14900],
];

const nombres = ['Carlos Pérez','María Gómez','Andrés Ruiz','Laura Martínez','Juan Torres','Camila Ríos','Sofía López','Diego Castro','Valentina Mora','Felipe Díaz','Paula Herrera','Miguel Sánchez','Diana Vargas','Sebastián León','Natalia Cruz','Julián Peña','Daniela Ortiz','Mateo Silva','Andrea Ramos','Kevin Mejía','Carolina Niño','Óscar Pardo','Luisa Gil','Santiago Rey','Manuela Arias','David Vega','Isabela Cano','Nicolás Soto','Sara Acosta','Tomás Lara'];

function rand(min,max){ return Math.floor(Math.random()*(max-min+1))+min; }
function pick(arr){ return arr[rand(0,arr.length-1)]; }
function money(n){ return Math.round(n/100)*100; }
function diasAtras(n){ const d=new Date(); d.setDate(d.getDate()-n); d.setHours(rand(8,21), rand(0,59), rand(0,59), 0); return d; }

async function main(){
  await mongoose.connect(process.env.MONGO_URI);
  const user = await User.findOne({ email: DEMO_EMAIL });
  if(!user) throw new Error('No existe la cuenta demo. Inicia sesión en demo una vez primero.');
  const userId = user._id;

  const existingProducts = await Product.countDocuments({ userId });
  const existingOrders = await Order.countDocuments({ userId, notas: /\[DEMO_SEED\]/ });
  if (existingProducts >= 100 && existingOrders >= 130) {
    console.log('La cuenta demo ya tiene datos sembrados. No se duplicó.');
    await mongoose.disconnect();
    return;
  }

  // 30 platos con imagen/descripcion
  const platosDocs = platos.map((p, i) => ({
    nombre: p[0], categoria: p[1], descripcion: p[2], precio: p[3],
    imagen: IMG[i % IMG.length], disponible: true, stock: rand(10,80), userId
  }));

  // completar hasta 100 productos de inventario/venta
  const categoriasInv = ['Bebidas','Acompañamientos','Postres','Entradas','Adicionales','Salsas','Cafetería'];
  const baseInv = ['Agua Botella','Gaseosa Cola','Gaseosa Naranja','Té Frío','Café Americano','Café con Leche','Chocolate Caliente','Pan de Ajo','Porción Arroz','Porción Ensalada','Porción Frijol','Extra Queso','Extra Tocineta','Salsa BBQ','Salsa Rosada','Salsa Picante','Helado Vainilla','Helado Chocolate','Flan Casero','Galleta Avena','Croissant','Sandwich Jamón','Jugo Mora','Jugo Lulo','Granizado Limón','Milo Frío','Empanada Pollo','Deditos Queso','Chorizo','Tostadas'];
  const invDocs = [];
  for (let i=0;i<70;i++){
    const base = baseInv[i % baseInv.length];
    const n = Math.floor(i/baseInv.length)+1;
    invDocs.push({
      nombre: n===1 ? base : `${base} ${n}`,
      categoria: categoriasInv[i % categoriasInv.length],
      descripcion: `Producto de inventario para operación diaria (${base.toLowerCase()}).`,
      precio: money(rand(2500, 22000)),
      imagen: i < 20 ? IMG[(i+5) % IMG.length] : null,
      disponible: true,
      stock: rand(15, 200),
      userId
    });
  }

  // limpiar productos demo previos sembrados por este script? No, solo insertar faltantes.
  let createdProducts = [];
  if (existingProducts < 100) {
    // insert only missing count up to 100 total
    const toCreate = [...platosDocs, ...invDocs].slice(0, Math.max(0, 100 - existingProducts));
    if (toCreate.length) createdProducts = await Product.insertMany(toCreate, { ordered:false });
  }
  const products = await Product.find({ userId }).lean();
  console.log(`Productos demo total: ${products.length} (insertados ahora: ${createdProducts.length})`);

  // Alimentos / insumos
  const alimentosN = ['Tomate','Cebolla','Lechuga','Pollo','Carne molida','Pan hamburguesa','Queso','Papa','Arroz','Aceite','Salsa de tomate','Harina','Huevos','Leche','Camarón'];
  const existentesAl = await Alimento.countDocuments({ userId });
  if (existentesAl < 15) {
    const alDocs = alimentosN.slice(0, 15-existentesAl).map((nombre, idx)=>({
      nombre, stock: rand(30,200), stockInicial: 200, usado: rand(0,30), valor: money(rand(2000,25000)), medida: ['kg','kg','kg','kg','kg','unds','kg','kg','kg','lt','lt','kg','unds','lt','kg'][idx]||'unds',
      productos: products[idx] ? [{ productoId: products[idx]._id, cantidadRequerida: 1 }] : [],
      userId
    }));
    if (alDocs.length) await Alimento.insertMany(alDocs, { ordered:false });
  }

  // Mesas
  const mesasExist = await Mesa.countDocuments({ userId });
  if (mesasExist < 10) {
    const mesaDocs = [];
    for(let i=1;i<=10;i++) mesaDocs.push({ numero:i, nombre:`Mesa ${i}`, capacidad: rand(2,6), estado:'disponible', userId });
    await Mesa.insertMany(mesaDocs, { ordered:false }).catch(()=>{});
  }

  const allProducts = await Product.find({ userId }).lean();
  const pickProd = () => pick(allProducts);

  function makeItems(count){
    const used = new Set();
    const items=[]; let total=0;
    for(let i=0;i<count;i++){
      let p = pickProd();
      let guard=0; while(used.has(String(p._id)) && guard<10){ p=pickProd(); guard++; }
      used.add(String(p._id));
      const cantidad = rand(1,4);
      const precio = p.precio || money(rand(5000,30000));
      total += precio*cantidad;
      items.push({
        producto: p._id,
        nombreProducto: p.nombre,
        categoriaProducto: p.categoria || 'General',
        cantidad,
        precio,
        estadosIndividuales: [{ cantidad, estado: 'entregado' }]
      });
    }
    return {items,total};
  }

  const orders = [];
  // 100 ventas liquidadas
  for(let i=0;i<100;i++){
    const {items,total} = makeItems(rand(1,5));
    const metodo = pick(['efectivo','transferencia','mixto']);
    let pagos=[];
    if(metodo==='mixto'){
      const p1 = money(total*rand(30,70)/100); const p2 = total-p1;
      pagos=[{metodo:'efectivo',monto:p1,fecha:diasAtras(rand(0,45)),liquidado:true},{metodo:'transferencia',monto:p2,fecha:diasAtras(rand(0,45)),liquidado:true}];
    } else {
      pagos=[{metodo, monto:total, fecha:diasAtras(rand(0,45)), liquidado:true}];
    }
    const createdAt = diasAtras(rand(0,60));
    orders.push({
      mesa: `Mesa ${rand(1,10)}`,
      items,total, estado:'entregado', metodoPago:metodo, pagos, totalPagado:total, reciboDia:false,
      notas:'[DEMO_SEED] Venta liquidada demo', userId, mesero: pick(['Ana','Luis','Carlos','Demo Admin']),
      source:'local', clienteNombre: pick(nombres), createdAt, updatedAt: createdAt
    });
  }

  // 30 ventas a crédito con diferentes abonos/cuotas
  for(let i=0;i<30;i++){
    const {items,total} = makeItems(rand(1,4));
    const cuotas = pick([2,3,4,5,6]);
    const abonosHechos = rand(1, Math.max(1, cuotas-1)); // parcial
    const valorCuota = Math.floor(total/cuotas);
    let acumulado = 0;
    const pagos=[];
    for(let a=0;a<abonosHechos;a++){
      const monto = (a===abonosHechos-1 && abonosHechos===cuotas) ? (total-acumulado) : Math.min(valorCuota + rand(-1000,1000), total-acumulado);
      const m = Math.max(1000, money(monto));
      acumulado += m;
      pagos.push({ metodo: pick(['efectivo','transferencia']), monto:m, fecha:diasAtras(rand(0,30)), liquidado:false });
    }
    if (acumulado > total) { acumulado = total; pagos[pagos.length-1].monto -= (acumulado-total); }
    const saldo = Math.max(0, total - acumulado);
    const createdAt = diasAtras(rand(0,30));
    orders.push({
      mesa: `Mesa ${rand(1,10)}`,
      items,total, estado:'entregado', metodoPago: pagos.length>1 ? 'mixto' : pagos[0].metodo,
      pagos, totalPagado: acumulado, reciboDia:false,
      notas:`[DEMO_SEED] Crédito demo - ${abonosHechos}/${cuotas} abonos, saldo ${saldo}`,
      userId, mesero: pick(['Ana','Luis','Carlos','Demo Admin']),
      source:'local', clienteNombre: pick(nombres), createdAt, updatedAt: createdAt
    });
  }

  if (existingOrders < 130) {
    const faltan = 130 - existingOrders;
    const toInsert = orders.slice(0, faltan);
    await Order.insertMany(toInsert, { ordered:false });
    console.log(`Órdenes demo insertadas: ${toInsert.length}`);
  } else {
    console.log('Órdenes demo ya existían.');
  }

  // 100 ventas liquidadas resumen: crear liquidaciones (agrupadas por día)
  const liqExist = await Liquidacion.countDocuments({ userId, observaciones: /\[DEMO_SEED\]/ });
  if (liqExist < 20) {
    const liqs=[];
    for(let i=0;i<20;i++){
      const ingresos = money(rand(120000, 950000));
      const gastos = money(rand(20000, 250000));
      const base = money(rand(50000, 150000));
      const fecha = diasAtras(i*2+1);
      liqs.push({
        fecha, cajaInicial: base, valorBase: base,
        ingresos: { totalPedidos: ingresos, pedidos: [] },
        egresos: { totalGastos: gastos, gastos: [] },
        movimientosCaja: [
          { tipo:'ingreso', monto: money(rand(10000,50000)), motivo:'Venta adicional mostrador', fecha },
          { tipo:'retiro', monto: money(rand(5000,30000)), motivo:'Compra menor', fecha }
        ],
        observaciones:'[DEMO_SEED] Liquidación demo',
        userId, cerrada: true
      });
    }
    await Liquidacion.insertMany(liqs, { ordered:false });
    console.log(`Liquidaciones demo insertadas: ${liqs.length}`);
  } else {
    console.log('Liquidaciones demo ya existían.');
  }

  const [pCount,oCount,lCount,aCount] = await Promise.all([
    Product.countDocuments({userId}),
    Order.countDocuments({userId}),
    Liquidacion.countDocuments({userId}),
    Alimento.countDocuments({userId})
  ]);
  console.log('RESUMEN FINAL DEMO:', {productos:pCount, ordenes:oCount, liquidaciones:lCount, alimentos:aCount});
  await mongoose.disconnect();
}

main().catch(e=>{ console.error(e); process.exit(1); });
