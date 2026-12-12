"""Edición de una orden de reparación antes de que empiece la reparación."""
from tests.test_ventas_stock_caja import _abrir_caja


def _cliente(client, user, nombre="Ana"):
    return client.post("/api/clients/", headers=user["headers"], json={"nombre": nombre}).json()


def _orden(client, user, cliente, precio=20000, **extra):
    r = client.post("/api/repairs/", headers=user["headers"], json={
        "cliente_id": cliente["id"], "equipo": {"marca": "Samsung", "modelo": "A10"},
        "tipos_reparacion": [{"tipo_id": "x", "nombre": "Pantalla", "precio": precio}] if precio else [], **extra})
    assert r.status_code == 200, r.text
    return r.json()


def _editar(client, user, orden, **cambios):
    datos = {"cliente_id": orden["cliente_id"], "equipo": orden["equipo"], "vendedor_id": orden.get("vendedor_id"),
             "fecha_estimada_entrega": orden.get("fecha_estimada_entrega"), "tipos_reparacion": orden["tipos_reparacion"],
             "notas_internas": orden.get("notas_internas"), "garantia_dias": orden.get("garantia_dias", 90)}
    datos.update(cambios)
    return client.put(f"/api/repairs/{orden['id']}/editar", headers=user["headers"], json=datos)


def test_corregir_datos_y_reparaciones(client, admin, vendedor):
    a, b = _cliente(client, vendedor, "Ana"), _cliente(client, vendedor, "Beto")
    o = _orden(client, vendedor, a)
    r = _editar(client, vendedor, o, cliente_id=b["id"],
                equipo={"marca": "Motorola", "modelo": "G32", "imei": None, "problema_descripcion": "No carga",
                        "bloqueo_tipo": "pin", "bloqueo_valor": "1234"},
                tipos_reparacion=[{"tipo_id": "y", "nombre": "Pin de carga", "precio": 15000},
                                  {"tipo_id": "z", "nombre": "Batería", "precio": 10000}])
    assert r.status_code == 200, r.text
    e = r.json()
    assert e["cliente_id"] == b["id"] and e["equipo"]["marca"] == "Motorola"
    assert e["precio_total"] == 25000 and e["saldo_pendiente"] == 25000 and e["estado"] == "ingresada"
    act = client.get("/api/actividad/", headers=admin["headers"]).json()
    filas = act["items"] if isinstance(act, dict) else act
    desc = next(f["descripcion"] for f in filas if "editada" in f.get("descripcion", ""))
    assert "cliente: Ana → Beto" in desc and "Samsung A10 → Motorola G32" in desc and "$ 25.000,00" in desc
    assert "1234" not in desc  # el código de desbloqueo no se registra


def test_sin_reparaciones_vuelve_a_diagnostico(client, vendedor):
    o = _orden(client, vendedor, _cliente(client, vendedor))
    r = _editar(client, vendedor, o, tipos_reparacion=[])
    assert r.status_code == 200 and r.json()["estado"] == "en_diagnostico" and r.json()["precio_total"] == 0


def test_no_baja_de_lo_pagado(client, cajero):
    _abrir_caja(client, cajero)
    o = _orden(client, cajero, _cliente(client, cajero), sena={"monto": 10000, "metodo": "efectivo"})
    r = _editar(client, cajero, o, tipos_reparacion=[{"tipo_id": "x", "nombre": "Pantalla", "precio": 8000}])
    assert r.status_code == 400 and "ya pagó" in r.json()["detail"]
    r = _editar(client, cajero, o, tipos_reparacion=[{"tipo_id": "x", "nombre": "Pantalla", "precio": 12000}])
    assert r.status_code == 200 and r.json()["saldo_pendiente"] == 2000


def test_solo_antes_de_en_reparacion_y_sin_sucursal(client, admin, tecnico):
    o = _orden(client, tecnico, _cliente(client, tecnico))
    r = client.put(f"/api/repairs/{o['id']}", headers=tecnico["headers"], json={"estado": "en_reparacion"})
    assert r.status_code == 200, r.text
    r = _editar(client, tecnico, o)
    assert r.status_code == 400 and "antes de que empiece" in r.json()["detail"]
    # La sucursal no se puede cambiar por acá (el campo se ignora)
    o2 = _orden(client, admin, _cliente(client, admin))
    r = _editar(client, admin, o2, sucursal="sucursal_2")
    assert r.status_code == 200 and r.json()["sucursal"] == o2["sucursal"]


def test_deposito_no_puede(client, nuevo_usuario, vendedor):
    deposito = nuevo_usuario("Depo", "deposito")
    o = _orden(client, vendedor, _cliente(client, vendedor))
    assert _editar(client, deposito, o).status_code == 403



def test_quien_no_ve_el_codigo_lo_conserva(client, admin, vendedor):
    o = _orden(client, vendedor, _cliente(client, vendedor),
               equipo={"marca": "Samsung", "modelo": "A10", "bloqueo_tipo": "pin", "bloqueo_valor": "4321"})
    o = client.get(f"/api/repairs/{o['id']}", headers=vendedor["headers"]).json()
    assert o["equipo"]["bloqueo_valor"] is None  # el vendedor no lo ve
    r = _editar(client, vendedor, o, equipo={**o["equipo"], "modelo": "A20"})
    assert r.status_code == 200, r.text
    vista = client.get(f"/api/repairs/{o['id']}", headers=admin["headers"]).json()
    assert vista["equipo"]["bloqueo_valor"] == "4321" and vista["equipo"]["modelo"] == "A20"
