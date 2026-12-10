"""Descuentos y recargos por medio de pago (lista de precios)."""


def test_ajustes_arrancan_en_cero_y_los_ve_cualquiera(client, vendedor):
    r = client.get("/api/precios/ajustes", headers=vendedor["headers"])
    assert r.status_code == 200
    assert r.json() == {"efectivo": 0, "transferencia": 0, "debito": 0, "usd": 0, "redondeo": 10}


def test_solo_el_admin_los_cambia(client, admin, cajero, vendedor):
    assert client.put("/api/precios/ajustes", headers=cajero["headers"], json={"efectivo": -10}).status_code == 403
    r = client.put("/api/precios/ajustes", headers=admin["headers"], json={"efectivo": -10, "transferencia": -5, "debito": 3.5, "usd": -15, "redondeo": 100})
    assert r.status_code == 200, r.text
    assert client.get("/api/precios/ajustes", headers=vendedor["headers"]).json() == {
        "efectivo": -10, "transferencia": -5, "debito": 3.5, "usd": -15, "redondeo": 100}
    act = client.get("/api/actividad/", headers=admin["headers"]).json()
    filas = act["items"] if isinstance(act, dict) else act
    assert any("Efectivo: sin ajuste → 10 % de descuento" in f.get("descripcion", "") for f in filas)


def test_limites(client, admin):
    assert client.put("/api/precios/ajustes", headers=admin["headers"], json={"efectivo": -95}).status_code == 422
    assert client.put("/api/precios/ajustes", headers=admin["headers"], json={"debito": 301}).status_code == 422
    assert client.put("/api/precios/ajustes", headers=admin["headers"], json={"redondeo": 50}).status_code == 422
