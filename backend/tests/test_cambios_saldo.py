"""Cambios de productos de una venta y saldo a favor del cliente."""
from tests.test_ventas_stock_caja import _producto, _abrir_caja, _stock
from tests.test_cobro_medios import _ajustes


def _cliente(client, admin, nombre="Ana"):
    r = client.post("/api/clients/", headers=admin["headers"], json={"nombre": nombre})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def _venta(client, user, items, total, pagos, **extra):
    r = client.post("/api/sales/", headers=user["headers"], json={
        "items": [{"producto_id": p["id"], "nombre_producto": p["nombre"], "cantidad": c,
                   "precio_unitario": p["precio_venta"], "subtotal": p["precio_venta"] * c} for p, c in items],
        "total": total, "pagos": pagos, **extra})
    assert r.status_code == 200, r.text
    return r.json()


def _cambio(client, user, venta_id, devueltos, nuevos, total, **extra):
    return client.post(f"/api/sales/{venta_id}/cambio", headers=user["headers"], json={
        "items_devueltos": [{"indice": i, "cantidad": c, "vuelve_stock": True} for i, c in devueltos],
        "items_nuevos": [{"producto_id": p["id"], "cantidad": c} for p, c in nuevos],
        "total": total, "motivo": "Talle", **extra})


def _venta_db(client, admin, vid):
    return client.get(f"/api/sales/{vid}", headers=admin["headers"]).json()


def _esperado(client, cajero):
    return client.get("/api/cash/actual", headers=cajero["headers"]).json()["esperado_por_metodo"]


def _reporte(client, admin):
    r = client.get("/api/reports/ventas?periodo=hoy", headers=admin["headers"]).json()
    return r["total"], {m["metodo"]: round(m["total"], 2) for m in r["por_metodo"]}


def test_cambio_por_algo_mas_caro_paga_la_diferencia_con_su_descuento(client, admin, cajero):
    _ajustes(client, admin, efectivo=-10, transferencia=0, debito=0, usd=0, redondeo=10)
    a = _producto(client, admin, stock1=5, precio=10000, nombre="Funda")
    b = _producto(client, admin, stock1=5, precio=15000, nombre="Templado")
    _abrir_caja(client, cajero)
    v = _venta(client, cajero, [(a, 1)], 9000, [{"metodo": "efectivo", "aplicar_descuento": True, "monto": 0}])
    antes = _esperado(client, cajero)["efectivo"]
    # Entrega lo que pagó $ 9.000 (lista 10.000); lo nuevo vale 15.000: paga 5.000 de lista − 10 % = 4.500
    r = _cambio(client, cajero, v["id"], [(0, 1)], [(b, 1)], 13500, pagos=[{"metodo": "efectivo", "aplicar_descuento": True, "monto": 0}])
    assert r.status_code == 200, r.text
    nueva = _venta_db(client, admin, r.json()["venta_nueva"]["id"])
    assert nueva["total"] == 13500 and nueva["subtotal"] == 15000
    assert nueva["cambio_de"]["numero_venta"] == v["numero_venta"]
    assert [(p["metodo"], p["monto"], p["base"]) for p in nueva["pagos"]] == [("cambio", 9000, 10000), ("efectivo", 4500, 5000)]
    original = _venta_db(client, admin, v["id"])
    d = original["devoluciones"][0]
    assert d["tipo"] == "cambio" and d["monto"] == 9000 and d["cambio"]["numero_venta"] == nueva["numero_venta"]
    assert d["cambio"]["cobrado"] == 4500 and d["cambio"]["sobrante"] == 0
    assert all(p["por_cambio"] for p in d["pagos"])
    # A la caja entra solo la diferencia; el stock se mueve
    assert _esperado(client, cajero)["efectivo"] == antes + 4500
    assert _stock(client, a["id"]) == 5 and _stock(client, b["id"]) == 4
    # Reportes: total y por medio dan lo que entró de verdad (9.000 + 4.500)
    total, por_metodo = _reporte(client, admin)
    assert total == 13500 and por_metodo == {"efectivo": 13500}


def test_cambio_por_algo_igual_no_cobra_nada(client, admin, cajero):
    a = _producto(client, admin, stock1=5, precio=10000, nombre="Funda roja")
    b = _producto(client, admin, stock1=5, precio=10000, nombre="Funda azul")
    _abrir_caja(client, cajero)
    v = _venta(client, cajero, [(a, 2)], 20000, [{"metodo": "transferencia", "monto": 0}])
    r = _cambio(client, cajero, v["id"], [(0, 1)], [(b, 1)], 10000)
    assert r.status_code == 200, r.text
    nueva = _venta_db(client, admin, r.json()["venta_nueva"]["id"])
    assert [p["metodo"] for p in nueva["pagos"]] == ["cambio"] and nueva["total"] == 10000
    total, por_metodo = _reporte(client, admin)
    assert total == 20000 and por_metodo == {"transferencia": 20000}
    assert "cambio" not in _esperado(client, cajero)
    # La venta de un cambio no se cancela; la original tampoco (tiene el cambio)
    assert client.put(f"/api/sales/{nueva['_id']}/cancel", headers=cajero["headers"]).status_code == 400
    assert client.put(f"/api/sales/{v['id']}/cancel", headers=cajero["headers"]).status_code == 400
    # De la original queda 1 unidad para devolver o cambiar
    r = _cambio(client, cajero, v["id"], [(0, 2)], [(b, 1)], 10000)
    assert r.status_code == 400


def test_cambio_por_algo_mas_barato_devuelve_la_diferencia(client, admin, cajero):
    _ajustes(client, admin, efectivo=-10, transferencia=0, debito=0, usd=0, redondeo=10)
    a = _producto(client, admin, stock1=5, precio=20000, nombre="Cargador")
    b = _producto(client, admin, stock1=5, precio=5000, nombre="Cable")
    _abrir_caja(client, cajero)
    v = _venta(client, cajero, [(a, 1)], 18000, [{"metodo": "efectivo", "aplicar_descuento": True, "monto": 0}])
    antes = _esperado(client, cajero)["efectivo"]
    # Pagó 18.000 por 20.000 de lista; lo nuevo es 5.000 de lista: se aplican 4.500 y se devuelven 13.500
    r = _cambio(client, cajero, v["id"], [(0, 1)], [(b, 1)], 4500, diferencia="devolver")
    assert r.status_code == 200, r.text
    assert r.json()["aplicado"] == 4500 and r.json()["sobrante"] == 13500
    assert _esperado(client, cajero)["efectivo"] == antes - 13500
    total, por_metodo = _reporte(client, admin)
    assert total == 4500 and por_metodo == {"efectivo": 4500}
    # Sin elegir qué hacer con la diferencia, no se registra
    v2 = _venta(client, cajero, [(a, 1)], 18000, [{"metodo": "efectivo", "aplicar_descuento": True, "monto": 0}])
    assert _cambio(client, cajero, v2["id"], [(0, 1)], [(b, 1)], 4500).status_code == 400
    # Devolver por otro medio
    r = _cambio(client, cajero, v2["id"], [(0, 1)], [(b, 1)], 4500, diferencia="devolver",
                pagos_devolucion=[{"metodo": "transferencia", "monto": 13500}])
    assert r.status_code == 200, r.text
    assert _esperado(client, cajero).get("transferencia") == -13500


def test_cambio_deja_saldo_a_favor_y_se_usa_en_otra_venta(client, admin, cajero):
    a = _producto(client, admin, stock1=5, precio=20000, nombre="Auricular")
    b = _producto(client, admin, stock1=5, precio=8000, nombre="Funda")
    c = _producto(client, admin, stock1=5, precio=30000, nombre="Parlante")
    _abrir_caja(client, cajero)
    v = _venta(client, cajero, [(a, 1)], 20000, [{"metodo": "efectivo", "monto": 0}])
    # La venta no tenía cliente: para el saldo hay que elegirlo
    r = _cambio(client, cajero, v["id"], [(0, 1)], [(b, 1)], 8000, diferencia="saldo")
    assert r.status_code == 400
    cli = _cliente(client, admin)
    antes = _esperado(client, cajero)["efectivo"]
    r = _cambio(client, cajero, v["id"], [(0, 1)], [(b, 1)], 8000, diferencia="saldo", cliente_id=cli)
    assert r.status_code == 200, r.text
    assert r.json()["saldo_cliente"] == 12000
    assert _esperado(client, cajero)["efectivo"] == antes  # el saldo no sale de la caja
    saldo = client.get(f"/api/clients/{cli}/saldo", headers=cajero["headers"]).json()
    assert saldo["saldo"] == 12000 and saldo["movimientos"][0]["monto"] == 12000
    assert client.get(f"/api/clients/{cli}", headers=cajero["headers"]).json()["saldo_a_favor"] == 12000
    total, _ = _reporte(client, admin)
    assert total == 8000

    # Usa el saldo: 30.000 − 12.000 = 18.000 en efectivo
    base = {"items": [{"producto_id": c["id"], "nombre_producto": c["nombre"], "cantidad": 1,
                       "precio_unitario": 30000, "subtotal": 30000}],
            "pagos": [{"metodo": "efectivo", "monto": 0}], "cliente_id": cli}
    assert client.post("/api/sales/", headers=cajero["headers"], json={**base, "total": 0, "usar_saldo": 99999}).status_code == 400
    assert client.post("/api/sales/", headers=cajero["headers"], json={**base, "cliente_id": None, "total": 18000, "usar_saldo": 12000}).status_code == 400
    r = client.post("/api/sales/", headers=cajero["headers"], json={**base, "total": 30000, "usar_saldo": 12000})
    assert r.status_code == 200, r.text
    venta = _venta_db(client, admin, r.json()["id"])
    assert [(p["metodo"], p["monto"]) for p in venta["pagos"]] == [("saldo", 12000), ("efectivo", 18000)]
    assert client.get(f"/api/clients/{cli}/saldo", headers=cajero["headers"]).json()["saldo"] == 0
    assert _esperado(client, cajero)["efectivo"] == antes + 18000
    assert "saldo" not in _esperado(client, cajero)
    # Reportes: el saldo dado resta y el usado suma (en su renglón)
    total, por_metodo = _reporte(client, admin)
    assert total == 38000 and por_metodo == {"efectivo": 38000, "saldo": 0}
    # Al cancelar la venta el saldo vuelve al cliente
    assert client.put(f"/api/sales/{venta['_id']}/cancel", headers=cajero["headers"]).status_code == 200
    assert client.get(f"/api/clients/{cli}/saldo", headers=cajero["headers"]).json()["saldo"] == 12000


def test_saldo_cubre_toda_la_venta_y_devolucion_vuelve_al_saldo(client, admin, cajero):
    _ajustes(client, admin, efectivo=-10, transferencia=0, debito=0, usd=0, redondeo=10)
    a = _producto(client, admin, stock1=5, precio=10000, nombre="Funda")
    _abrir_caja(client, cajero)
    cli = _cliente(client, admin)
    v = _venta(client, cajero, [(a, 2)], 18000, [{"metodo": "efectivo", "aplicar_descuento": True, "monto": 0}], cliente_id=cli)
    # Devolución como saldo a favor
    r = client.post(f"/api/sales/{v['id']}/devolucion", headers=cajero["headers"], json={
        "motivo": "No lo quiere", "items": [{"indice": 0, "cantidad": 2}], "pagos": [{"metodo": "saldo", "monto": 18000}]})
    assert r.status_code == 200, r.text
    assert client.get(f"/api/clients/{cli}/saldo", headers=cajero["headers"]).json()["saldo"] == 18000
    # El saldo cubre todo (sin descuento por medio: el saldo vale lo que dice)
    r = client.post("/api/sales/", headers=cajero["headers"], json={
        "items": [{"producto_id": a["id"], "nombre_producto": a["nombre"], "cantidad": 1,
                   "precio_unitario": 10000, "subtotal": 10000}],
        "pagos": None, "cliente_id": cli, "total": 10000, "usar_saldo": 10000})
    assert r.status_code == 200, r.text
    venta = _venta_db(client, admin, r.json()["id"])
    assert [(p["metodo"], p["monto"]) for p in venta["pagos"]] == [("saldo", 10000)]
    # Devolverla: por defecto, al saldo
    r = client.post(f"/api/sales/{venta['_id']}/devolucion", headers=cajero["headers"], json={
        "motivo": "Otra vez", "items": [{"indice": 0, "cantidad": 1}]})
    assert r.status_code == 200, r.text
    assert r.json()["devolucion"]["pagos"] == [{"metodo": "saldo", "monto": 10000}]
    assert client.get(f"/api/clients/{cli}/saldo", headers=cajero["headers"]).json()["saldo"] == 18000


def test_cambio_de_producto_sin_descuento_y_devolucion_posterior(client, admin, cajero):
    _ajustes(client, admin, efectivo=-10, transferencia=0, debito=0, usd=0, redondeo=0)
    a = _producto(client, admin, stock1=5, precio=10000, nombre="Funda")
    s = _producto(client, admin, stock1=5, precio=10000, nombre="Celular sin descuento")
    client.put(f"/api/products/{s['id']}", headers=admin["headers"], json={"sin_descuento_medio": True})
    b = _producto(client, admin, stock1=5, precio=12000, nombre="Templado")
    _abrir_caja(client, cajero)
    # 10.000 con descuento (9.000) + 10.000 sin descuento = 19.000
    v = _venta(client, cajero, [(a, 1), (s, 1)], 19000, [{"metodo": "efectivo", "aplicar_descuento": True, "monto": 0}])
    # Cambia el sin descuento (pagó 10.000) por uno de 12.000: paga 2.000 − 10 % = 1.800
    r = _cambio(client, cajero, v["id"], [(1, 1)], [(b, 1)], 11800, pagos=[{"metodo": "efectivo", "aplicar_descuento": True, "monto": 0}])
    assert r.status_code == 200, r.text
    assert r.json()["aplicado"] == 10000
    # Devolver después lo que se llevó: lo del cambio vuelve en efectivo (es lo que pagó)
    nueva = r.json()["venta_nueva"]["id"]
    r = client.post(f"/api/sales/{nueva}/devolucion", headers=cajero["headers"], json={
        "motivo": "No anda", "items": [{"indice": 0, "cantidad": 1}]})
    assert r.status_code == 200, r.text
    assert r.json()["devolucion"]["pagos"] == [{"metodo": "efectivo", "monto": 11800}]
    total, por_metodo = _reporte(client, admin)
    assert total == 9000 and por_metodo == {"efectivo": 9000}


def test_cambio_permisos_y_validaciones(client, admin, cajero, vendedor):
    a = _producto(client, admin, stock1=5, precio=10000, nombre="Funda")
    b = _producto(client, admin, stock1=0, precio=10000, nombre="Sin stock")
    _abrir_caja(client, cajero)
    v = _venta(client, cajero, [(a, 1)], 10000, [{"metodo": "efectivo", "monto": 0}])
    assert _cambio(client, vendedor, v["id"], [(0, 1)], [(a, 1)], 10000).status_code == 403
    assert _cambio(client, cajero, v["id"], [(0, 1)], [(b, 1)], 10000).status_code == 400  # sin stock
    assert _cambio(client, cajero, v["id"], [(0, 1)], [], 10000).status_code == 400
    assert _cambio(client, cajero, v["id"], [(0, 1)], [(a, 1)], 10000, motivo=" ").status_code == 400
    assert _cambio(client, cajero, v["id"], [(0, 1)], [(a, 1)], 9999).status_code == 409  # total distinto
    # Nada quedó registrado por los intentos fallidos
    original = _venta_db(client, admin, v["id"])
    assert not original.get("devoluciones") and _stock(client, a["id"]) == 4
    # Mismo producto (otra unidad): vale lo mismo
    r = _cambio(client, cajero, v["id"], [(0, 1)], [(a, 1)], 10000, clave_idempotencia="k1")
    assert r.status_code == 200, r.text
    again = _cambio(client, cajero, v["id"], [(0, 1)], [(a, 1)], 10000, clave_idempotencia="k1")
    assert again.json()["numero"] == r.json()["numero"]
    assert _stock(client, a["id"]) == 4


def test_cambio_paga_la_diferencia_en_dolares_o_con_tarjeta(client, admin, cajero):
    from tests.test_precios_usd import _dolar
    _dolar(client, admin, 1000)
    _ajustes(client, admin, efectivo=0, transferencia=0, debito=0, usd=-10, redondeo=10)
    a = _producto(client, admin, stock1=5, precio=10000, nombre="Funda")
    b = _producto(client, admin, stock1=5, precio=30000, nombre="Auricular")
    _abrir_caja(client, cajero)
    v = _venta(client, cajero, [(a, 2)], 20000, [{"metodo": "efectivo", "monto": 0}])
    antes = _esperado(client, cajero)
    # Diferencia 20.000 de lista en dólares −10 % = 18.000 = US$ 18; entrega US$ 20: vuelto $ 2.000
    r = _cambio(client, cajero, v["id"], [(0, 1)], [(b, 1)], 28000, pagos=[{"metodo": "usd", "monto": 20}])
    assert r.status_code == 200, r.text
    assert r.json()["venta_nueva"]["vuelto"] == 2000
    despues = _esperado(client, cajero)
    # Los US$ 20 entran a su valor en pesos y el vuelto sale del efectivo
    assert despues["usd"] - antes.get("usd", 0) == 20000 and despues["efectivo"] - antes["efectivo"] == -2000
    # Con crédito en 3 cuotas +10 %: 20.000 de lista → 22.000
    t = client.post("/api/tarjetas/", headers=admin["headers"], json={
        "nombre": "Visa prueba", "planes": [{"cuotas": 1, "recargo": 0}, {"cuotas": 3, "recargo": 10}]}).json()
    r = _cambio(client, cajero, v["id"], [(0, 1)], [(b, 1)], 32000,
                pagos=[{"metodo": "credito", "monto": 0, "tarjeta_id": t["id"], "cuotas": 3}])
    assert r.status_code == 200, r.text
    nueva = _venta_db(client, admin, r.json()["venta_nueva"]["id"])
    assert [(p["metodo"], p["monto"]) for p in nueva["pagos"]] == [("cambio", 10000), ("credito", 22000)]


def test_saldo_que_cubre_todo_y_la_caja_muestra_solo_el_dinero(client, admin, cajero):
    a = _producto(client, admin, stock1=5, precio=20000, nombre="Parlante")
    b = _producto(client, admin, stock1=5, precio=5000, nombre="Cable")
    _abrir_caja(client, cajero)
    cli = _cliente(client, admin)
    v = _venta(client, cajero, [(a, 1)], 20000, [{"metodo": "efectivo", "monto": 0}], cliente_id=cli)
    assert _cambio(client, cajero, v["id"], [(0, 1)], [(b, 1)], 5000, diferencia="saldo").status_code == 200
    # El frontend manda pagos vacíos cuando el saldo cubre todo
    r = client.post("/api/sales/", headers=cajero["headers"], json={
        "items": [{"producto_id": b["id"], "nombre_producto": "Cable", "cantidad": 1, "precio_unitario": 5000, "subtotal": 5000}],
        "pagos": [], "cliente_id": cli, "total": 5000, "usar_saldo": 5000})
    assert r.status_code == 200, r.text
    venta = _venta_db(client, admin, r.json()["id"])
    assert venta["metodo_pago"] == "saldo"
    caja = client.get("/api/cash/actual", headers=cajero["headers"]).json()
    # Entraron 20.000 en dinero; la venta del cambio y la pagada con saldo no suman en la caja
    assert caja["total_ventas_hoy"] == 20000
    montos = {m["descripcion"].split(" (")[0]: m["monto"] for m in caja["movimientos_completos"] if m["concepto"] == "venta"}
    assert montos[f"Venta {venta['numero_venta']}"] == 0
