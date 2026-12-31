        async function imprimirFacturaPOS() {
            if (!pedidoParaImprimir) {
                if (typeof currentOrderIdForPayment !== 'undefined' && currentOrderIdForPayment) {
                    if (typeof obtenerDatosPedidoParaImprimir === 'function') {
                        await obtenerDatosPedidoParaImprimir(currentOrderIdForPayment);
                    }
                }

                if (!pedidoParaImprimir) {
                    Swal.fire('Error', 'No hay datos del pedido para imprimir', 'error');
                    return;
                }
            }

            const btn = document.querySelector('.btn-primary[onclick*="imprimirFacturaPOS"]');
            if(btn) btn.disabled = true;

            try {
                const currUser = typeof currentUser !== 'undefined' ? currentUser : {};
                const datosFactura = {
                    _id: pedidoParaImprimir._id,
                    mesa: pedidoParaImprimir.mesa,
                    items: pedidoParaImprimir.items,
                    total: pedidoParaImprimir.total,
                    restauranteNombre: currUser.nombreRestaurante || "RESTAURANTE",
                    clienteNombre: pedidoParaImprimir.clienteNombre || '',
                    clienteCcNit: pedidoParaImprimir.clienteCcNit || ''
                };

                // === PRIORIDAD 1: Bluetooth directo (tablet) ===
                if (typeof BluetoothPrinter !== 'undefined' && BluetoothPrinter.isConnected()) {
                    try {
                        if (typeof mostrarEstadoImpresion === 'function') mostrarEstadoImpresion('imprimiendo');
                        await BluetoothPrinter.printFactura(datosFactura);
                        if (typeof mostrarEstadoImpresion === 'function') mostrarEstadoImpresion('exito');
                        
                        const btn = document.querySelector('.btn-primary[onclick*="imprimirFacturaPOS"]');
                        if(btn) btn.disabled = false;
                        return; // ⬅️ IMPORTANTE: Termina aquí si imprimió por BT
                    } catch (e) {
                        console.error('❌ Error imprimiendo factura por Bluetooth directo:', e);
                        Swal.fire({
                            title: 'Error Bluetooth',
                            text: 'No se pudo imprimir por Bluetooth directo. Intentando alternativas...',
                            icon: 'warning',
                            timer: 2000,
                            showConfirmButton: false
                        });
                        // Si falla, continua a las demás alternativas
                    }
                }

                const hasBridge = localStorage.getItem('autoPrintComanda') === 'true';
                const isAndroid = /android/i.test(navigator.userAgent);

                if (hasBridge && !isAndroid) {
                    const result = await Swal.fire({
                        title: 'Imprimir Factura',
                        text: 'Tienes el Print Bridge activado. ¿Cómo deseas imprimir?',
                        icon: 'question',
                        showCancelButton: true,
                        showDenyButton: true,
                        confirmButtonText: '🔌 Vía Print Bridge',
                        denyButtonText: '🪟 Vía Windows',
                        cancelButtonText: 'Cancelar'
                    });

                    if (result.isConfirmed) {
                        if (typeof mostrarEstadoImpresion === 'function') {
                            mostrarEstadoImpresion('imprimiendo');
                        }

                        try {
                            const response = await fetch('http://127.0.0.1:3001/print-factura', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify(datosFactura)
                            });

                            const data = await response.json();

                            if (data.success) {
                                if (typeof mostrarEstadoImpresion === 'function') {
                                    mostrarEstadoImpresion('exito');
                                }
                                console.log('✅ Impresión enviada al Bridge exitosamente');
                            } else {
                                console.warn('❌ Error del Bridge, usando fallback a Windows:', data.message);
                                Swal.fire({
                                    title: 'Bridge sin responder',
                                    text: 'Hubo un error con el Bridge. Imprimiendo vía normal...',
                                    icon: 'warning',
                                    timer: 2500,
                                    showConfirmButton: false
                                });
                                setTimeout(() => { imprimirVentanaNueva(); }, 500);
                            }
                        } catch (err) {
                            console.warn('❌ Error de conexión al Bridge, usando fallback a Windows:', err);
                            Swal.fire({
                                title: 'Bridge no detectado',
                                text: 'No se pudo conectar al Bridge. Imprimiendo vía normal...',
                                icon: 'warning',
                                timer: 2500,
                                showConfirmButton: false
                            });
                            setTimeout(() => { imprimirVentanaNueva(); }, 500);
                        }
                    } else if (result.isDenied) {
                        imprimirVentanaNueva();
                    }
                } else if (hasBridge && isAndroid) {
                    // En Android, el bridge corre en bridge-android.html (PWA separada)
                    const result = await Swal.fire({
                        title: 'Imprimir Factura',
                        text: '¿Cómo deseas imprimir? (En Android, usa el Bridge Android para impresión automática)',
                        icon: 'question',
                        showCancelButton: true,
                        showDenyButton: true,
                        confirmButtonText: '🤖 Abrir Bridge Android',
                        denyButtonText: '🖨️ Imprimir ahora',
                        cancelButtonText: 'Cancelar'
                    });

                    if (result.isConfirmed) {
                        const bridgeWindow = window.open('bridge-android.html', '_blank');
                        if (bridgeWindow) {
                            bridgeWindow.addEventListener('load', () => {
                                setTimeout(() => {
                                    bridgeWindow.postMessage({
                                        type: 'print-comanda',
                                        order: pedidoParaImprimir
                                    }, '*');
                                }, 500);
                            });
                        }
                        Swal.fire({
                            title: 'Bridge Android abierto',
                            text: 'Enviando comanda a la impresora...',
                            icon: 'info',
                            timer: 4000,
                            showConfirmButton: false
                        });
                    } else if (result.isDenied) {
                        imprimirVentanaNueva();
                    }
                } else {
                    // Sin Bridge, sin Android, sin Bluetooth -> abrir modal de impresión del navegador
                    imprimirVentanaNueva();
                }
            } catch (error) {
                console.error('Error:', error);
                if (typeof mostrarEstadoImpresion === 'function') {
                    mostrarEstadoImpresion('error');
                }
            } finally {
                if(btn) btn.disabled = false;
            }
        }

        function generarTextoFactura(pedidoCustom) {
            const pedido = pedidoCustom || (typeof pedidoParaImprimir !== 'undefined' ? pedidoParaImprimir : null);
            if (!pedido) return '';
            const esPersonalizado = Boolean(pedidoCustom);
            const fechaBase = pedido.fechaFactura || pedido.createdAt;
            let fecha = new Date(fechaBase);
            if (Number.isNaN(fecha.getTime())) fecha = new Date();
            const fechaStr = fecha.toLocaleDateString('es-CO', {
                day: '2-digit', month: '2-digit', year: 'numeric'
            });
            const horaStr = fecha.toLocaleTimeString('es-CO', {
                hour: '2-digit', minute: '2-digit'
            });

            const metodoPagoRaw = esPersonalizado
                ? (pedido.metodoPago || 'efectivo')
                : (typeof metodoPagoSeleccionado !== 'undefined' ? metodoPagoSeleccionado : 'efectivo');
            const metodoPago = String(metodoPagoRaw || 'efectivo').toLowerCase();
            const metodoPagoTexto = metodoPago === 'transferencia' ? 'TRANSFERENCIA' : metodoPago === 'mixto' ? 'MIXTO' : 'EFECTIVO';

            const currUser = typeof currentUser !== 'undefined' && currentUser ? currentUser : {};
            const nombreRestaurante = pedido.restauranteNombre || currUser.nombreRestaurante || 'RESTAURANTE';
            const nitValor = pedido.nitRestaurante || currUser.nitRestaurante || '';
            const nitRestaurante = nitValor ? `NIT: ${nitValor}` : '';

            const cliNom = esPersonalizado ? '' : (typeof clienteNombreSeleccionado !== 'undefined' ? clienteNombreSeleccionado : '');
            const cliCcNit = esPersonalizado ? '' : (typeof clienteCcNitSeleccionado !== 'undefined' ? clienteCcNitSeleccionado : '');
            const clienteNom = pedido.clienteNombre || cliNom || '';
            const clienteNit = pedido.clienteCcNit || cliCcNit || '';

            const ancho = 32;
            function center(texto) {
                const t = texto.trim();
                const espacios = Math.max(0, ancho - t.length);
                const izq = Math.floor(espacios / 2);
                return ' '.repeat(izq) + t;
            }
            function linea(texto) {
                return texto;
            }
            function separador(caracter) {
                return caracter.repeat(ancho);
            }
            function col2(izq, der) {
                const tIzq = String(izq).trim();
                const tDer = String(der).trim();
                const espacios = Math.max(1, ancho - tIzq.length - tDer.length);
                return tIzq + ' '.repeat(espacios) + tDer;
            }

            let texto = '';

            texto += center(nombreRestaurante) + '\n';
            if (nitRestaurante) texto += center(nitRestaurante) + '\n';
            texto += center('FACTURA DE VENTA') + '\n';
            texto += separador('=') + '\n\n';

            texto += col2('Fecha:', fechaStr) + '\n';
            texto += col2('Hora:', horaStr) + '\n';
            if (clienteNom) {
                texto += col2('Cliente:', clienteNom.toUpperCase()) + '\n';
                if (clienteNit) texto += col2('CC/NIT:', clienteNit) + '\n';
            }
            texto += col2('Mesa:', pedido.mesa || '') + '\n';
            texto += col2('Pedido:', '#' + String(pedido._id || '').slice(-6).toUpperCase()) + '\n';
            texto += separador('-') + '\n';

            texto += '\n' + center(metodoPagoTexto) + '\n';
            if (metodoPago === 'mixto') {
                let detalleMixto = [];
                if (esPersonalizado) {
                    detalleMixto = obtenerDetalleMixtoDesdePagos(pedido.pagos);
                } else if (typeof window !== 'undefined' && Array.isArray(window._pagosMixtosParaPago)) {
                    detalleMixto = window._pagosMixtosParaPago;
                }
                detalleMixto.forEach(p => {
                    const etiqueta = p.metodo === 'transferencia' ? 'Transferencia:' : 'Efectivo:';
                    texto += col2(etiqueta, `$${Number(p.monto || 0).toLocaleString('es-CO')}`) + '\n';
                });
            }
            texto += separador('-') + '\n';

            const itemsPedido = Array.isArray(pedido.items) ? pedido.items : [];
            itemsPedido.forEach(item => {
                const nombre = (item.productoInfo && item.productoInfo.nombre)
                    || (item.producto && typeof item.producto === 'object' && item.producto.nombre)
                    || item.nombreProducto || item.nombre || 'Producto';
                const cantidad = Number(item.cantidad || 1);
                const precio = Number(item.precio || 0);
                const subtotal = cantidad * precio;

                texto += '\n' + nombre + '\n';
                texto += col2(`Cant: ${cantidad} x $${precio.toLocaleString('es-CO')}`, `$${subtotal.toLocaleString('es-CO')}`) + '\n';
            });

            texto += '\n' + separador('=') + '\n';
            texto += col2('TOTAL:', `$${Number(pedido.total || 0).toLocaleString('es-CO')}`) + '\n';
            texto += separador('-') + '\n\n';

            texto += center('¡Gracias por su compra!') + '\n';
            texto += center('Vuelva pronto') + '\n\n';
            texto += separador('=') + '\n';

            return texto;
        }

        function obtenerDetalleMixtoDesdePagos(pagos) {
            const totales = { efectivo: 0, transferencia: 0 };
            (Array.isArray(pagos) ? pagos : []).forEach(p => {
                const m = String((p && p.metodo) || '').toLowerCase();
                const monto = Number((p && p.monto) || 0);
                if (m === 'efectivo' || m === 'transferencia') {
                    if (monto > 0) totales[m] += monto;
                }
            });
            const detalle = [];
            if (totales.efectivo > 0) detalle.push({ metodo: 'efectivo', monto: totales.efectivo });
            if (totales.transferencia > 0) detalle.push({ metodo: 'transferencia', monto: totales.transferencia });
            return detalle;
        }

        function imprimirVentanaNueva(pedidoCustom) {
            const textoFactura = generarTextoFactura(pedidoCustom);
            const textoSeguro = textoFactura
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');

            const win = window.open('', '_blank', 'width=380,height=600,menubar=no,toolbar=no,location=no,status=no');
            if (!win) {
                if (typeof Swal !== 'undefined') {
                    Swal.fire('Error', 'Permite ventanas emergentes para imprimir', 'error');
                } else if (typeof alert !== 'undefined') {
                    alert('Permite ventanas emergentes para imprimir');
                }
                return;
            }

            win.document.write(`<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>Factura</title>
    <style>
        @page {
            size: 58mm auto;
            margin: 0;
        }
        body {
            font-family: 'Courier New', Courier, monospace;
            font-size: 11px;
            line-height: 1.3;
            white-space: pre-wrap;
            width: 58mm;
            margin: 0 auto;
            padding: 3mm 2mm;
            color: #000;
            word-wrap: break-word;
        }
        @media print {
            body { padding: 0; }
        }
    </style>
</head>
<body>${textoSeguro}</body>
</html>`);
            win.document.close();
            win.focus();

            setTimeout(() => {
                win.print();
            }, 500);
        }

        function crearElementoImpresion() {
            removerElementoImpresion();

            const printContainer = document.createElement('div');
            printContainer.id = 'print-container';
            printContainer.innerHTML = `<pre style="font-family:'Courier New',monospace;font-size:11px;white-space:pre-wrap;width:58mm;margin:0 auto;padding:3mm 2mm;">${generarTextoFactura()}</pre>`;
            document.body.appendChild(printContainer);
        }

        function removerElementoImpresion() {
            const printContainers = document.querySelectorAll('#print-container');
            printContainers.forEach(container => container.remove());
        }

        window.addEventListener('afterprint', () => {
            removerElementoImpresion();
        });
