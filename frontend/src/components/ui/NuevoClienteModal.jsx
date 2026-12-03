import { useState } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import { clientesService } from "../../services/clientes.service";
import { mensajeError } from "../../utils/helpers";
import { errorDni, errorTelefono, primerError } from "../../utils/validaciones";
import InputValidado from "./InputValidado";

// Lo buscado -> campos: solo números = DNI (hasta 8) o teléfono; si no, nombre y apellido
function datosIniciales(texto) {
  const t = String(texto || "").trim();
  const vacio = { nombre: "", apellido: "", dni: "", telefono: "" };
  if (!t) return vacio;
  const digitos = t.replace(/[\s-]/g, "");
  if (/^\d+$/.test(digitos)) return digitos.length <= 8 ? { ...vacio, dni: digitos } : { ...vacio, telefono: t };
  const [nombre, ...resto] = t.split(/\s+/);
  return { ...vacio, nombre, apellido: resto.join(" ") };
}

// Alta rápida de un cliente desde otra pantalla (orden de reparación, venta).
// "inicial" precarga lo que se buscó: un nombre, un DNI o un teléfono.
export default function NuevoClienteModal({ onClose, onSave, inicial = "" }) {
  const [form, setForm] = useState(() => ({
    ...datosIniciales(inicial),
    email: "",
    direccion: "",
  }));
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation(); // puede abrirse desde otro formulario (la venta): no lo envía
    const errorForm = primerError([form.dni, errorDni], [form.telefono, errorTelefono]);
    if (errorForm) {
      toast.error(errorForm);
      return;
    }
    setLoading(true);
    try {
      const cliente = await clientesService.create(form);
      toast.success("Cliente creado");
      onSave(cliente);
    } catch (error) {
      toast.error(mensajeError(error, "Error al crear el cliente"));
    } finally {
      setLoading(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl" role="dialog" aria-labelledby="titulo-nuevo-cliente">
        <div className="p-6 border-b border-gray-100">
          <h2 id="titulo-nuevo-cliente" className="text-lg font-semibold text-gray-800">Nuevo Cliente</h2>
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
    </div>,
    document.body,
  );
}
