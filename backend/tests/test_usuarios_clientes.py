"""Usuarios y clientes (incluido el alta de cliente desde una orden de reparación)."""


def test_api_arranca(client):
    assert client.get("/").status_code == 200


# ── Usuarios ────────────────────────────────────────────────────────────

def test_crear_usuario_guarda_sucursales(client, admin):
    r = client.post("/api/users/", headers=admin["headers"], json={
        "nombre": "Ana", "usuario": "ana", "password": "clave1234",
        "rol": "vendedor", "sucursales": ["sucursal_2"],
    })
    assert r.status_code == 200, r.text
    assert r.json()["sucursales"] == ["sucursal_2"]
    lista = client.get("/api/users/", headers=admin["headers"]).json()
    ana = next(u for u in lista if u["usuario"] == "ana")
    assert ana["sucursales"] == ["sucursal_2"]


def test_crear_usuario_rol_invalido(client, admin):
    r = client.post("/api/users/", headers=admin["headers"], json={
        "nombre": "X", "usuario": "xx1", "password": "clave1234", "rol": "jefe",
    })
    assert r.status_code == 400


def test_crear_usuario_usuario_repetido_sin_importar_mayusculas(client, admin):
    datos = {"nombre": "Ana", "usuario": "ana", "password": "clave1234", "rol": "vendedor"}
    assert client.post("/api/users/", headers=admin["headers"], json=datos).status_code == 200
    r = client.post("/api/users/", headers=admin["headers"], json={**datos, "usuario": "ANA"})
    assert r.status_code == 400


def test_editar_usuario_usuario_repetido(client, admin):
    a = client.post("/api/users/", headers=admin["headers"], json={
        "nombre": "Ana", "usuario": "ana", "password": "clave1234", "rol": "vendedor"}).json()
    client.post("/api/users/", headers=admin["headers"], json={
        "nombre": "Beto", "usuario": "beto", "password": "clave1234", "rol": "vendedor"})
    r = client.put(f"/api/users/{a['id']}", headers=admin["headers"], json={"usuario": "beto"})
    assert r.status_code == 400


def test_editar_usuario_cambia_sucursales(client, admin):
    a = client.post("/api/users/", headers=admin["headers"], json={
        "nombre": "Ana", "usuario": "ana", "password": "clave1234", "rol": "vendedor"}).json()
    r = client.put(f"/api/users/{a['id']}", headers=admin["headers"], json={
        "sucursales": ["sucursal_1", "sucursal_2"]})
    assert r.status_code == 200, r.text
    assert r.json()["sucursales"] == ["sucursal_1", "sucursal_2"]


def test_usuario_id_invalido_da_404(client, admin):
    assert client.delete("/api/users/no-es-un-id", headers=admin["headers"]).status_code == 404


def test_solo_admin_gestiona_usuarios(client, vendedor):
    assert client.get("/api/users/", headers=vendedor["headers"]).status_code == 403


# ── Clientes ────────────────────────────────────────────────────────────

FORM_VACIO = {"nombre": "Juan", "apellido": "", "dni": "", "telefono": "", "email": "", "direccion": ""}


def test_crear_cliente_con_campos_vacios(client, tecnico):
    """El formulario de la orden de reparación manda "" en los campos que no se completan."""
    r = client.post("/api/clients", headers=tecnico["headers"], json=FORM_VACIO, follow_redirects=True)
    assert r.status_code == 200, r.text
    assert r.json()["email"] is None


def test_dos_clientes_sin_dni(client, vendedor):
    """Un DNI vacío no debe chocar con otro cliente sin DNI."""
    assert client.post("/api/clients/", headers=vendedor["headers"], json=FORM_VACIO).status_code == 200
    r = client.post("/api/clients/", headers=vendedor["headers"], json={**FORM_VACIO, "nombre": "Pedro"})
    assert r.status_code == 200, r.text


def test_cliente_dni_repetido(client, vendedor):
    datos = {**FORM_VACIO, "dni": "30111222"}
    assert client.post("/api/clients/", headers=vendedor["headers"], json=datos).status_code == 200
    r = client.post("/api/clients/", headers=vendedor["headers"], json={**datos, "dni": " 30111222 "})
    assert r.status_code == 400


def test_cliente_email_invalido_da_mensaje_claro(client, vendedor):
    r = client.post("/api/clients/", headers=vendedor["headers"], json={**FORM_VACIO, "email": "juan@"})
    assert r.status_code == 422


def test_editar_cliente_puede_borrar_email(client, vendedor):
    c = client.post("/api/clients/", headers=vendedor["headers"], json={**FORM_VACIO, "email": "j@test.com"}).json()
    r = client.put(f"/api/clients/{c['id']}", headers=vendedor["headers"], json={**FORM_VACIO, "email": ""})
    assert r.status_code == 200, r.text
    assert r.json()["email"] is None


def test_desactivar_y_reactivar_cliente(client, admin, vendedor):
    c = client.post("/api/clients/", headers=vendedor["headers"], json=FORM_VACIO).json()
    client.delete(f"/api/clients/{c['id']}", headers=admin["headers"])
    assert client.get(f"/api/clients/{c['id']}", headers=admin["headers"]).json()["activo"] is False
    client.delete(f"/api/clients/{c['id']}", headers=admin["headers"])
    assert client.get(f"/api/clients/{c['id']}", headers=admin["headers"]).json()["activo"] is True


def test_cliente_id_invalido_da_404(client, vendedor):
    assert client.get("/api/clients/xyz", headers=vendedor["headers"]).status_code == 404


def test_orden_con_cliente_recien_creado(client, vendedor):
    c = client.post("/api/clients/", headers=vendedor["headers"], json=FORM_VACIO)
    assert c.status_code == 200, c.text
    r = client.post("/api/repairs/", headers=vendedor["headers"], json={
        "cliente_id": c.json()["id"],
        "equipo": {"marca": "Samsung", "modelo": "A10", "problema_descripcion": "No carga"},
    })
    assert r.status_code == 200, r.text
    assert r.json()["numero_orden"].startswith("OR-")


def test_orden_con_cliente_inexistente(client, vendedor):
    r = client.post("/api/repairs/", headers=vendedor["headers"], json={
        "cliente_id": "000000000000000000000000",
        "equipo": {"marca": "Samsung", "modelo": "A10"},
    })
    assert r.status_code == 400


# ── Ingreso con nombre de usuario ──

def test_ingreso_con_nombre_de_usuario(client, admin):
    assert client.post("/api/users/", headers=admin["headers"], json={
        "nombre": "Ana López", "usuario": "Ana.Lopez", "password": "clave1234", "rol": "vendedor"}).status_code == 200
    r = client.post("/api/auth/login", data={"username": " ANA.lopez ", "password": "clave1234"})
    assert r.status_code == 200, r.text
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"}).json()
    assert me["usuario"] == "ana.lopez" and "email" not in me
    r = client.post("/api/auth/login", data={"username": "ana.lopez", "password": "otra"})
    assert r.status_code == 401 and r.json()["detail"] == "Usuario o contraseña incorrectos"
    assert "email" not in client.get("/api/users/", headers=admin["headers"]).json()[0]


def test_usuario_invalido(client, admin):
    for malo in ("ab", "con espacio", "julián", "a@b.com", "x" * 31):
        r = client.post("/api/users/", headers=admin["headers"], json={
            "nombre": "Ana", "usuario": malo, "password": "clave1234", "rol": "vendedor"})
        assert r.status_code == 422, malo


def test_usuarios_viejos_reciben_usuario_desde_el_email(client, db):
    from app.utils.nombre_usuario import asignar_usuarios_faltantes
    for email in ("Julián.Pérez@local.com", "julian.perez@otro.com", "yo@x.com"):
        client.portal.call(db.usuarios.insert_one, {"nombre": "X", "email": email, "password": "x", "rol": "vendedor"})
    client.portal.call(asignar_usuarios_faltantes, db)
    client.portal.call(asignar_usuarios_faltantes, db)  # se puede correr de nuevo sin cambios
    docs = client.portal.call(db.usuarios.find({"email": {"$exists": True}}).sort("_id", 1).to_list, None)
    assert [d["usuario"] for d in docs] == ["julian.perez", "julian.perez2", "yousuario"]
