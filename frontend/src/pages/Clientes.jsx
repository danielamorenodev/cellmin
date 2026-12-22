import { useState, useEffect } from "react";
import {
  Plus,
  Search,
  Edit,
  Trash2,
  User,
  Phone,
  Mail,
  ToggleLeft,
  Wallet,
  X,
} from "lucide-react";
import { clientesService } from "../services/clientes.service";
import toast from "react-hot-toast";
import InputValidado from "../components/ui/InputValidado";
import { errorDni, errorTelefono, primerError } from "../utils/validaciones";
import { confirmar } from "../utils/confirmar";
import MenuAcciones from "../components/ui/MenuAcciones";
import Paginacion from "../components/ui/Paginacion";
import ThOrdenable from "../components/ui/ThOrdenable";
import { useTabla } from "../hooks/useTabla";
import { formatCurrency, formatDateTime, mensajeError } from "../utils/helpers";

// Saldo a favor del cliente y de dónde salió (cambios, devoluciones) y dónde se usó
function SaldoClienteModal({ cliente, onClose }) {
  const [datos, setDatos] = useState(null);
  useEffect(() => {
    clientesService
      .getSaldo(cliente.id)
      .then(setDatos)
      .catch((e) => toast.error(mensajeError(e, "No se pudo cargar el saldo")));
  }, [cliente.id]);
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-xl" role="dialog" aria-labelledby="titulo-saldo">
        <div className="flex items-center justify-between p-6 border-b border-gray-100">
          <div>
            <h2 id="titulo-saldo" className="text-lg font-semibold text-gray-800">
              Saldo a favor · {cliente.nombre} {cliente.apellido || ""}
            </h2>
            <p className="text-sm text-gray-500">
              Disponible: <span className="font-semibold text-green-700">{formatCurrency(datos?.saldo ?? cliente.saldo_a_favor ?? 0)}</span>
            </p>
          </div>
          <button type="button" data-cerrar onClick={onClose} aria-label="Cerrar" className="p-2 hover:bg-gray-100 rounded-lg">
            <X size={18} className="text-gray-500" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">
          {!datos ? (
            <p className="text-sm text-gray-500 text-center py-6">Cargando...</p>
          ) : datos.movimientos.length === 0 ? (
            <p className="text-sm text-gray-500 text-center py-6">Todavía no tuvo saldo a favor.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                <tr>
                  <th className="col-centro px-3 py-2">Fecha</th>
                  <th className="px-3 py-2 text-left">Concepto</th>
                  <th className="col-num px-3 py-2">Movimiento</th>
                  <th className="col-num px-3 py-2">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {datos.movimientos.map((m, i) => (
                  <tr key={i}>
                    <td className="col-centro px-3 py-2 text-gray-600 whitespace-nowrap">{formatDateTime(m.fecha)}</td>
                    <td className="px-3 py-2 text-gray-700">{m.concepto}</td>
                    <td className={`col-num px-3 py-2 font-medium ${m.monto < 0 ? "text-gray-700" : "text-green-700"}`}>
                      {m.monto < 0 ? "- " : "+ "}
                      {formatCurrency(Math.abs(m.monto))}
                    </td>
                    <td className="col-num px-3 py-2 text-gray-700">{formatCurrency(m.saldo ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

function ClienteModal({ cliente, onClose, onSave }) {
  const [form, setForm] = useState({
    nombre: cliente?.nombre || "",
    apellido: cliente?.apellido || "",
    dni: cliente?.dni || "",
    telefono: cliente?.telefono || "",
    email: cliente?.email || "",
    direccion: cliente?.direccion || "",
  });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errorForm = primerError([form.dni, errorDni], [form.telefono, errorTelefono]);
    if (errorForm) {
      toast.error(errorForm);
      return;
    }
    setLoading(true);
    try {
      if (cliente) {
        await clientesService.update(cliente.id, form);
        toast.success("Cliente actualizado");
      } else {
        await clientesService.create(form);
        toast.success("Cliente creado");
      }
      onSave();
    } catch (error) {
      toast.error(mensajeError(error, "Error al guardar el cliente"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl">
        <div className="p-6 border-b border-gray-100">
          <h2 className="text-lg font-semibold text-gray-800">
            {cliente ? "Editar Cliente" : "Nuevo Cliente"}
          </h2>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Nombre *
              </label>
              <input
                type="text"
                required
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Apellido
              </label>
              <input
                type="text"
                value={form.apellido}
                onChange={(e) => setForm({ ...form, apellido: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                DNI
              </label>
              <InputValidado
                type="text"
                inputMode="numeric"
                validar={errorDni}
                value={form.dni}
                onChange={(e) => setForm({ ...form, dni: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Teléfono
              </label>
              <InputValidado
                type="text"
                inputMode="tel"
                validar={errorTelefono}
                value={form.telefono}
                onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Email
            </label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Dirección
            </label>
            <input
              type="text"
              value={form.direccion}
              onChange={(e) => setForm({ ...form, direccion: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex gap-3 pt-2">
            <button data-cerrar
              type="button"
              onClick={onClose}
              className="flex-1 py-2 border border-gray-300 text-gray-700 rounded-xl text-sm hover:bg-gray-50 transition"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2 bg-blue-600 text-white rounded-xl text-sm hover:bg-blue-700 disabled:bg-blue-400 transition"
            >
              {loading ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function Clientes() {
  const [clientes, setClientes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filtros, setFiltros] = useState({
    busqueda: "",
    estado: "",
  });
  const [showModal, setShowModal] = useState(false);
  const [saldoDe, setSaldoDe] = useState(null);
  const [selectedCliente, setSelectedCliente] = useState(null);

  const fetchClientes = async () => {
    try {
      const data = await clientesService.getAll();
      setClientes(data);
    } catch (error) {
      toast.error("Error al cargar clientes");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClientes();
  }, []);

  const handleToggle = async (cliente) => {
    const accion = cliente.activo ? "desactivar" : "activar";
    if (
      !(await confirmar({
        mensaje: `¿Estás seguro de que querés ${accion} a ${cliente.nombre}?`,
        textoConfirmar: `Sí, ${accion}`,
        peligro: accion === "desactivar",
      }))
    )
      return;
    try {
      await clientesService.delete(cliente.id);
      toast.success(
        `Cliente ${accion === "desactivar" ? "desactivado" : "activado"}`,
      );
      fetchClientes();
    } catch (error) {
      toast.error("Error al actualizar cliente");
    }
  };

  const handleEdit = (cliente) => {
    setSelectedCliente(cliente);
    setShowModal(true);
  };

  const handleNew = () => {
    setSelectedCliente(null);
    setShowModal(true);
  };

  const handleSave = () => {
    setShowModal(false);
    fetchClientes();
  };

  const construirAcciones = (cliente) => [
    {
      label: "Ver saldo a favor",
      icono: <Wallet size={15} />,
      onClick: () => setSaldoDe(cliente),
    },
    {
      label: "Editar",
      icono: <Edit size={15} />,
      onClick: () => handleEdit(cliente),
    },
    {
      label: cliente.activo ? "Desactivar" : "Activar",
      icono: cliente.activo ? <Trash2 size={15} /> : <ToggleLeft size={15} />,
      onClick: () => handleToggle(cliente),
      peligro: !!cliente.activo,
    },
  ];

  const filtered = clientes.filter((c) => {
    if (
      filtros.busqueda &&
      !`${c.nombre} ${c.apellido} ${c.dni} ${c.telefono}`
        .toLowerCase()
        .includes(filtros.busqueda.toLowerCase())
    )
      return false;
    if (filtros.estado === "activo" && !c.activo) return false;
    if (filtros.estado === "inactivo" && c.activo) return false;
    return true;
  });


  const tabla = useTabla(filtered, {
    porPagina: 20,
    ordenInicial: { campo: "nombre", dir: "asc" },
    accessors: {
      nombre: (c) => `${c.nombre} ${c.apellido || ""}`.trim()
    },
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Clientes</h1>
          <p className="text-gray-500 text-sm mt-1">
            {clientes.length} clientes registrados
          </p>
        </div>
        <button type="button"
          onClick={handleNew}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition text-sm font-medium"
        >
          <Plus size={18} />
          Nuevo Cliente
        </button>
      </div>

      {/* Buscador */}
      <div className="barra-filtros flex flex-wrap gap-2">
        <div className="buscador relative flex-1">
          <Search
            size={18}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
          />
          <input
            type="text"
            placeholder="Buscar por nombre, DNI o teléfono..."
            value={filtros.busqueda}
            onChange={(e) =>
              setFiltros({ ...filtros, busqueda: e.target.value })
            }
            className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <select
          value={filtros.estado}
          onChange={(e) => setFiltros({ ...filtros, estado: e.target.value })}
          className="px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">Todos</option>
          <option value="activo">Activos</option>
          <option value="inactivo">Inactivos</option>
        </select>
      </div>

      {/* Tabla desktop / Cards mobile */}
      {loading ? (
        <div className="text-center py-12 text-gray-500">Cargando...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12">
          <User size={48} className="mx-auto text-gray-300 mb-3" />
          <p className="text-gray-500">No se encontraron clientes</p>
        </div>
      ) : (
        <>
          {/* Vista desktop */}
          <div className="hidden md:block bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  <ThOrdenable campo="nombre" tabla={tabla} className="px-6 py-3">Cliente</ThOrdenable>
                  <ThOrdenable campo="dni" tabla={tabla} className="px-6 py-3">DNI</ThOrdenable>
                  <ThOrdenable campo="telefono" tabla={tabla} className="px-6 py-3">Teléfono</ThOrdenable>
                  <ThOrdenable campo="email" tabla={tabla} className="px-6 py-3">Email</ThOrdenable>
                  <ThOrdenable campo="saldo_a_favor" tabla={tabla} className="col-num px-6 py-3">Saldo a favor</ThOrdenable>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {tabla.filas.map((cliente) => (
                  <tr key={cliente.id} className="hover:bg-gray-50 transition-[background-color]">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center">
                          <span className="text-blue-600 text-sm font-medium">
                            {cliente.nombre[0]}
                            {cliente.apellido?.[0]}
                          </span>
                        </div>
                        <div>
                          <span className="font-medium text-gray-800">
                            {cliente.nombre} {cliente.apellido}
                          </span>
                          {!cliente.activo && (
                            <span className="ml-2 px-1.5 py-0.5 bg-red-100 text-red-600 text-xs rounded-md">
                              Inactivo
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="col-centro px-6 py-4 text-sm text-gray-600">
                      {cliente.dni || "-"}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      {cliente.telefono || "-"}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      {cliente.email || "-"}
                    </td>
                    <td className={`col-num px-6 py-4 text-sm ${cliente.saldo_a_favor > 0 ? "font-medium text-green-700" : "text-gray-500"}`}>
                      {cliente.saldo_a_favor > 0 ? formatCurrency(cliente.saldo_a_favor) : "-"}
                    </td>
                    <td className="col-acc px-6 py-4 ">
                      <MenuAcciones acciones={construirAcciones(cliente)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Vista mobile */}
          <div className="md:hidden space-y-3">
            {tabla.filas.map((cliente) => (
              <div
                key={cliente.id}
                className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center">
                      <span className="text-blue-600 font-medium">
                        {cliente.nombre[0]}
                        {cliente.apellido?.[0]}
                      </span>
                    </div>
                    <div>
                      <p className="font-medium text-gray-800">
                        {cliente.nombre} {cliente.apellido}
                      </p>
                      {!cliente.activo && (
                        <span className="px-1.5 py-0.5 bg-red-100 text-red-600 text-xs rounded-md">
                          Inactivo
                        </span>
                      )}
                      <p className="text-xs text-gray-500">
                        DNI: {cliente.dni || "-"}
                      </p>
                    </div>
                  </div>
                  <MenuAcciones acciones={construirAcciones(cliente)} />
                </div>
                <div className="space-y-1">
                  {cliente.telefono && (
                    <div className="flex items-center gap-2 text-sm text-gray-600">
                      <Phone size={14} />
                      {cliente.telefono}
                    </div>
                  )}
                  {cliente.email && (
                    <div className="flex items-center gap-2 text-sm text-gray-600">
                      <Mail size={14} />
                      {cliente.email}
                    </div>
                  )}
                  {cliente.saldo_a_favor > 0 && (
                    <div className="flex items-center gap-2 text-sm font-medium text-green-700">
                      <Wallet size={14} />
                      Saldo a favor: {formatCurrency(cliente.saldo_a_favor)}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <Paginacion nombre={["cliente", "clientes"]}
            total={tabla.total}
            porPagina={tabla.porPagina}
            paginaActual={tabla.pagina}
            onChange={tabla.setPagina}
          />
        </>
      )}

      {saldoDe && <SaldoClienteModal cliente={saldoDe} onClose={() => setSaldoDe(null)} />}

      {/* Modal */}
      {showModal && (
        <ClienteModal
          cliente={selectedCliente}
          onClose={() => setShowModal(false)}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
