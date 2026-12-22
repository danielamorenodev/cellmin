import { Fragment, useEffect, useState } from "react";
import { mensajeError, formatCurrency } from "../utils/helpers";
import { Plus, Edit, Trash2, ToggleLeft, CreditCard, PlusCircle, X, Percent, Search, ChevronDown, ChevronUp } from "lucide-react";
import toast from "react-hot-toast";
import { confirmar } from "../utils/confirmar";
import { tarjetasService } from "../services/tarjetas.service";
import MenuAcciones from "../components/ui/MenuAcciones";
import InputNumero from "../components/ui/InputNumero";
import EncabezadoPagina from "../components/ui/EncabezadoPagina";
import Paginacion from "../components/ui/Paginacion";
import { useTabla } from "../hooks/useTabla";
import ThOrdenable from "../components/ui/ThOrdenable";
import { preciosService } from "../services/precios.service";
import { MEDIOS_CONFIG as MEDIOS_CONTADO, textoAjuste } from "../utils/listaPrecios";
import { REDONDEOS, invalidarConfigCobro } from "../utils/cobro";

const CAMPO =
  "w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500";


function TarjetaModal({ tarjeta, onClose, onSave }) {
  const [form, setForm] = useState({
    nombre: tarjeta?.nombre || "",
    debito: tarjeta?.debito ?? true,
    credito: tarjeta?.credito ?? true,
    planes: tarjeta?.planes?.length ? tarjeta.planes : [{ cuotas: 1, recargo: 0 }],
  });
  const [loading, setLoading] = useState(false);

  const cambiarPlan = (i, campo, valor) =>
    setForm({
      ...form,
      planes: form.planes.map((p, j) => (j === i ? { ...p, [campo]: valor } : p)),
    });

  const agregarPlan = () => {
    const usadas = form.planes.map((p) => Number(p.cuotas));
    const siguiente = [3, 6, 12, 18, 24].find((c) => !usadas.includes(c)) || "";
    setForm({ ...form, planes: [...form.planes, { cuotas: siguiente, recargo: 0 }] });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.debito && !form.credito) {
      toast.error("Marcá si la tarjeta es de débito, de crédito o de ambos");
      return;
    }
    const planes = form.planes
      .filter((p) => Number(p.cuotas) >= 1)
      .map((p) => ({ cuotas: Number(p.cuotas), recargo: Number(p.recargo) || 0 }));
    setLoading(true);
    try {
      const datos = { nombre: form.nombre.trim(), debito: form.debito, credito: form.credito, planes };
      if (tarjeta) {
        await tarjetasService.update(tarjeta.id, datos);
        toast.success(`Tarjeta ${datos.nombre} actualizada`);
      } else {
        await tarjetasService.create(datos);
        toast.success(`Tarjeta ${datos.nombre} creada`);
      }
      onSave();
    } catch (error) {
      toast.error(mensajeError(error, "Error al guardar la tarjeta"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-gray-100 shrink-0">
          <h2 className="text-lg font-semibold text-gray-800">
            {tarjeta ? "Editar tarjeta" : "Nueva tarjeta"}
          </h2>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          <div className="overflow-y-auto px-6 py-5 space-y-5">
            <div>
              <label htmlFor="tarjeta-nombre" className="block text-xs font-medium text-gray-600 mb-1">
                Nombre *
              </label>
              <input
                id="tarjeta-nombre"
                required
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                placeholder="ej.: Visa"
                className={CAMPO}
              />
            </div>
            <fieldset>
              <legend className="block text-xs font-medium text-gray-600 mb-1.5">Se acepta como</legend>
              <div className="flex gap-6">
                {[
                  ["debito", "Débito"],
                  ["credito", "Crédito"],
                ].map(([k, t]) => (
                  <label key={k} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form[k]}
                      onChange={(e) => setForm({ ...form, [k]: e.target.checked })}
                      className="w-4 h-4 text-blue-600"
                    />
                    {t}
                  </label>
                ))}
              </div>
            </fieldset>

            {form.credito && (
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Planes de cuotas (crédito)
                  </h3>
                  <button
                    type="button"
                    onClick={agregarPlan}
                    className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-700"
                  >
                    <PlusCircle size={15} /> Agregar plan
                  </button>
                </div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-gray-500">
                      <th className="text-left font-medium pb-1">Cuotas</th>
                      <th className="text-left font-medium pb-1 px-2">Recargo (%)</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody>
                    {form.planes.map((p, i) => (
                      <tr key={i}>
                        <td className="py-1">
                          <InputNumero
                            value={p.cuotas}
                            onChange={(v) => cambiarPlan(i, "cuotas", v)}
                            decimales={0}
                            disabled={Number(p.cuotas) === 1 && i === 0}
                            aria-label="Cantidad de cuotas"
                            className={CAMPO}
                          />
                        </td>
                        <td className="py-1 px-2">
                          <InputNumero
                            value={p.recargo}
                            onChange={(v) => cambiarPlan(i, "recargo", v)}
                            aria-label="Recargo en porcentaje"
                            className={CAMPO}
                          />
                        </td>
                        <td className="py-1 text-right">
                          {!(Number(p.cuotas) === 1 && i === 0) && (
                            <button
                              type="button"
                              onClick={() => setForm({ ...form, planes: form.planes.filter((_, j) => j !== i) })}
                              aria-label="Quitar plan"
                              className="p-1 text-gray-400 hover:text-red-600"
                            >
                              <X size={14} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-xs text-gray-500">
                  El recargo se suma solo al cobrar con esta tarjeta en esas cuotas. 1 pago siempre está disponible.
                </p>
              </section>
            )}
          </div>
          <div className="flex gap-3 px-6 py-3 border-t border-gray-100 shrink-0">
            <button data-cerrar
              type="button"
              onClick={onClose}
              className="flex-1 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm hover:bg-gray-50 transition"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:bg-blue-400 transition"
            >
              {loading ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Configuración → Medios de pago: redondeo, descuento o recargo de cada medio
// (contado y dólares en billete) sobre el precio de lista, y tarjetas con sus
// planes de cuotas.

const aTipo = (v) => ({ tipo: v < 0 ? "descuento" : v > 0 ? "recargo" : "ninguno", pct: Math.abs(Number(v) || 0) });
const desdeTipo = (f) => (f.tipo === "ninguno" ? 0 : (f.tipo === "descuento" ? -1 : 1) * (Number(f.pct) || 0));
const textoRedondeo = (r) => (r ? `A los ${formatCurrency(r).replace(",00", "")} más cercanos` : "Sin redondeo (con centavos)");

// Ejemplo de un medio: lista $ 99.990 (o US$ 100) con su ajuste y el redondeo
function ejemplo(medio, pct, redondeo) {
  if (medio === "usd") {
    const v = 100 * (1 + pct / 100);
    return { lista: "US$ 100", final: `US$ ${v.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` };
  }
  let v = 99990 * (1 + pct / 100);
  if (pct && redondeo) v = Math.floor(v / redondeo + 0.5) * redondeo;
  return { lista: formatCurrency(99990), final: formatCurrency(v) };
}

function EtiquetaAjuste({ pct }) {
  if (!pct) return <span className="px-2 py-1 rounded-lg text-xs font-medium bg-gray-100 text-gray-600">Sin ajuste</span>;
  return (
    <span
      className={`px-2 py-1 rounded-lg text-xs font-medium ${pct < 0 ? "bg-green-100 text-green-700" : "bg-orange-100 text-orange-700"}`}
    >
      {pct < 0 ? "Descuento" : "Recargo"} {Math.abs(pct).toLocaleString("es-AR")} %
    </span>
  );
}

// Ventana para editar el ajuste de un medio
function AjusteModal({ medio, valor, onClose, onSave }) {
  const [form, setForm] = useState(aTipo(valor));
  const [guardando, setGuardando] = useState(false);
  const guardar = async (e) => {
    e.preventDefault();
    if (form.tipo !== "ninguno" && !(Number(form.pct) > 0)) return toast.error(`Indicá el % de ${form.tipo}`);
    if (form.tipo === "descuento" && Number(form.pct) > 90) return toast.error("El descuento no puede pasar del 90 %");
    if (form.tipo === "recargo" && Number(form.pct) > 300) return toast.error("El recargo no puede pasar del 300 %");
    setGuardando(true);
    try {
      await onSave(desdeTipo(form));
    } finally {
      setGuardando(false);
    }
  };
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-sm shadow-xl" role="dialog" aria-labelledby="titulo-ajuste">
        <div className="flex items-center justify-between p-6 border-b border-gray-100">
          <h2 id="titulo-ajuste" className="text-lg font-semibold text-gray-800">
            {medio.label}
          </h2>
          <button data-cerrar type="button" onClick={onClose} aria-label="Cerrar" className="text-gray-500 hover:text-gray-600">
            <X size={20} />
          </button>
        </div>
        <form onSubmit={guardar} className="p-6 space-y-4">
          <div>
            <label htmlFor="ajuste-tipo" className="block text-sm font-medium text-gray-700 mb-1">
              Ajuste sobre el precio de lista
            </label>
            <select
              id="ajuste-tipo"
              value={form.tipo}
              onChange={(e) => setForm({ ...form, tipo: e.target.value })}
              className={CAMPO}
            >
              <option value="ninguno">Sin ajuste</option>
              <option value="descuento">Descuento</option>
              <option value="recargo">Recargo</option>
            </select>
          </div>
          {form.tipo !== "ninguno" && (
            <div>
              <label htmlFor="ajuste-pct" className="block text-sm font-medium text-gray-700 mb-1">
                Porcentaje de {form.tipo}
              </label>
              <div className="relative">
                <InputNumero
                  id="ajuste-pct"
                  value={form.pct}
                  onChange={(v) => setForm({ ...form, pct: v === "" ? "" : v })}
                  className={`${CAMPO} pr-8 text-right`}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">%</span>
              </div>
            </div>
          )}
          <div className="flex gap-3 pt-2">
            <button
              data-cerrar
              type="button"
              onClick={onClose}
              className="flex-1 py-2 border border-gray-300 text-gray-700 rounded-xl text-sm hover:bg-gray-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="flex-1 py-2 bg-blue-600 text-white rounded-xl text-sm hover:bg-blue-700 disabled:opacity-50"
            >
              {guardando ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function AjustesMedios() {
  const [ajustes, setAjustes] = useState(null); // { efectivo, transferencia, debito, usd, redondeo }
  const [editando, setEditando] = useState(null); // medio
  const [redondeo, setRedondeo] = useState(10);

  useEffect(() => {
    preciosService
      .getAjustes()
      .then((a) => {
        setAjustes(a);
        setRedondeo(a.redondeo);
      })
      .catch(() => toast.error("Error al cargar los descuentos por medio de pago"));
  }, []);

  // El servidor guarda todo junto: se manda lo actual con el cambio
  const guardar = async (cambios, mensaje) => {
    try {
      const a = await preciosService.guardarAjustes({ ...ajustes, ...cambios });
      setAjustes(a);
      setRedondeo(a.redondeo);
      invalidarConfigCobro();
      toast.success(mensaje);
      return true;
    } catch (error) {
      toast.error(mensajeError(error, "No se pudo guardar"));
      return false;
    }
  };

  if (!ajustes) return null;

  return (
    <>
      {/* Redondeo */}
      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5" aria-labelledby="titulo-redondeo">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="titulo-redondeo" className="font-semibold text-gray-800">
              Redondeo
            </h2>
            <p className="text-sm text-gray-500">Lo que se cobra con descuento o recargo, en pesos.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={redondeo}
              onChange={(e) => setRedondeo(Number(e.target.value))}
              aria-label="Redondeo"
              className="px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {REDONDEOS.map((r) => (
                <option key={r} value={r}>
                  {textoRedondeo(r)}
                </option>
              ))}
            </select>
            {redondeo !== ajustes.redondeo && (
              <button
                type="button"
                onClick={() => guardar({ redondeo }, `Redondeo: ${textoRedondeo(redondeo).toLowerCase()}`)}
                className="px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 text-sm font-medium"
              >
                Guardar
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Descuentos y recargos: listado */}
      <h2 className="font-semibold text-gray-800 flex items-center gap-2">
        <Percent size={18} className="text-blue-600" /> Descuentos y recargos por medio de pago
      </h2>
      <p className="text-sm text-gray-500 -mt-2">
        El descuento en efectivo se aplica solo si se marca «Aplicar descuento» al cobrar.
      </p>
      <div className="hidden lg:block bg-white rounded-2xl shadow-sm border border-gray-100 overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50 border-b border-gray-100">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Medio de pago</th>
              <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Ajuste</th>
              <th className="col-num px-6 py-3 text-xs font-medium text-gray-500 uppercase">Ejemplo</th>
              <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {MEDIOS_CONTADO.map((m) => {
              const ej = ejemplo(m.id, ajustes[m.id], ajustes.redondeo);
              return (
                <tr key={m.id} className="hover:bg-gray-50 transition-[background-color]">
                  <td className="px-6 py-4 font-medium text-gray-800">{m.label}</td>
                  <td className="col-centro px-6 py-4">
                    <EtiquetaAjuste pct={ajustes[m.id]} />
                  </td>
                  <td className="col-num px-6 py-4 text-sm text-gray-600 whitespace-nowrap">
                    {ej.lista} → <span className="font-medium text-gray-800">{ej.final}</span>
                  </td>
                  <td className="col-acc px-6 py-4">
                    <MenuAcciones acciones={[{ label: "Editar", icono: <Edit size={14} />, onClick: () => setEditando(m) }]} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="lg:hidden grid gap-3 sm:grid-cols-2">
        {MEDIOS_CONTADO.map((m) => {
          const ej = ejemplo(m.id, ajustes[m.id], ajustes.redondeo);
          return (
            <div key={m.id} className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
              <div className="flex items-center justify-between mb-2">
                <p className="font-medium text-gray-800">{m.label}</p>
                <MenuAcciones acciones={[{ label: "Editar", icono: <Edit size={14} />, onClick: () => setEditando(m) }]} />
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <EtiquetaAjuste pct={ajustes[m.id]} />
                <span className="text-xs text-gray-500">
                  {ej.lista} → {ej.final}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {editando && (
        <AjusteModal
          medio={editando}
          valor={ajustes[editando.id]}
          onClose={() => setEditando(null)}
          onSave={async (v) => {
            const pct = textoAjuste(v);
            if (await guardar({ [editando.id]: v }, `${editando.label}: ${pct ? pct : "sin ajuste"}`)) setEditando(null);
          }}
        />
      )}
    </>
  );
}

// Columna "Tipo": débito, crédito o ambos
const TIPOS = [
  { value: "", label: "Débito y crédito" },
  { value: "debito", label: "Débito" },
  { value: "credito", label: "Crédito" },
];

function Tipos({ t }) {
  return (
    <div className="flex flex-wrap gap-1">
      {t.debito && <span className="px-2 py-1 rounded-lg text-xs font-medium bg-blue-50 text-blue-700">Débito</span>}
      {t.credito && <span className="px-2 py-1 rounded-lg text-xs font-medium bg-purple-50 text-purple-700">Crédito</span>}
    </div>
  );
}

// En el listado, solo un resumen: "3 planes · hasta 6 cuotas"
function resumenPlanes(t) {
  if (!t.credito) return "—";
  const n = t.planes.length;
  const max = Math.max(...t.planes.map((p) => p.cuotas));
  return `${n} ${n === 1 ? "plan" : "planes"}${max > 1 ? ` · hasta ${max} cuotas` : ""}`;
}

// Al desplegar una tarjeta: todos sus planes
function DetallePlanes({ t, onEditar }) {
  return (
    <div className="space-y-3">
      {t.credito ? (
        <table className="w-full max-w-md text-sm">
          <thead>
            <tr className="text-xs text-gray-500 uppercase">
              <th className="celda-sub text-left font-medium pb-1">Plan</th>
              <th className="celda-sub text-right font-medium pb-1">Recargo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {t.planes.map((p) => (
              <tr key={p.cuotas}>
                <td className="celda-sub py-1.5 text-gray-700">{p.cuotas === 1 ? "1 pago" : `${p.cuotas} cuotas`}</td>
                <td className="celda-sub py-1.5 text-right">
                  {p.recargo > 0 ? (
                    <span className="text-orange-700 font-medium">+{p.recargo} %</span>
                  ) : (
                    <span className="text-gray-500">Sin interés</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-sm text-gray-500">Solo débito: no tiene planes de cuotas.</p>
      )}
      <button type="button" onClick={onEditar} className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline">
        <Edit size={14} /> {t.credito ? "Editar planes" : "Editar tarjeta"}
      </button>
    </div>
  );
}

function Estado({ activo }) {
  return (
    <span
      className={`px-2 py-1 rounded-lg text-xs font-medium ${activo ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}
    >
      {activo ? "Activa" : "Inactiva"}
    </span>
  );
}

export default function MediosPago() {
  const [tarjetas, setTarjetas] = useState([]);
  const [filtros, setFiltros] = useState({ busqueda: "", tipo: "", estado: "" });
  const [abiertas, setAbiertas] = useState(() => new Set());
  const alternarAbierta = (id) =>
    setAbiertas((prev) => {
      const nuevo = new Set(prev);
      if (nuevo.has(id)) nuevo.delete(id);
      else nuevo.add(id);
      return nuevo;
    });
  const filtradas = tarjetas.filter(
    (t) =>
      (!filtros.busqueda || t.nombre.toLowerCase().includes(filtros.busqueda.trim().toLowerCase())) &&
      (!filtros.tipo || t[filtros.tipo]) &&
      (!filtros.estado || (filtros.estado === "activa") === !!t.activo),
  );
  const tabla = useTabla(filtradas, {
    porPagina: 20,
    ordenInicial: { campo: "nombre", dir: "asc" },
    accessors: {
      tipo: (t) => `${t.debito ? "1" : "0"}${t.credito ? "1" : "0"}`,
      planes: (t) => (t.credito ? t.planes.length : 0),
      estado: (t) => (t.activo ? 0 : 1),
    },
  });
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // null | {} | tarjeta

  const cargar = () =>
    tarjetasService
      .getAll()
      .then(setTarjetas)
      .catch(() => toast.error("Error al cargar las tarjetas"))
      .finally(() => setLoading(false));

  useEffect(() => {
    cargar();
  }, []);

  const alternar = async (t) => {
    const accion = t.activo ? "desactivar" : "activar";
    if (
      !(await confirmar({
        mensaje: `¿Estás seguro de que querés ${accion} la tarjeta ${t.nombre}?`,
        detalle: t.activo ? "No se va a poder elegir al cobrar." : undefined,
        textoConfirmar: `Sí, ${accion}`,
        peligro: t.activo,
      }))
    )
      return;
    try {
      await tarjetasService.update(t.id, { activo: !t.activo });
      toast.success(`Tarjeta ${t.nombre} ${t.activo ? "desactivada" : "activada"}`);
      cargar();
    } catch (error) {
      toast.error(mensajeError(error, "Error al actualizar la tarjeta"));
    }
  };

  const acciones = (t) => [
    { label: "Editar", icono: <Edit size={14} />, onClick: () => setModal(t) },
    {
      label: t.activo ? "Desactivar" : "Activar",
      icono: t.activo ? <Trash2 size={14} /> : <ToggleLeft size={14} />,
      onClick: () => alternar(t),
      peligro: t.activo,
    },
  ];

  return (
    <div className="space-y-6">
      <EncabezadoPagina
        titulo="Medios de pago"
        subtitulo={`${tarjetas.length} ${tarjetas.length === 1 ? "tarjeta registrada" : "tarjetas registradas"}`}
      >
        <button type="button"
          onClick={() => setModal({})}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition text-sm font-medium"
        >
          <Plus size={18} /> Nueva Tarjeta
        </button>
      </EncabezadoPagina>

      <AjustesMedios />

      <h2 className="font-semibold text-gray-800 flex items-center gap-2">
        <CreditCard size={18} className="text-blue-600" /> Tarjetas y planes de cuotas
      </h2>

      {/* Filtros */}
      <div className="barra-filtros flex flex-wrap gap-2">
        <div className="buscador relative flex-1 min-w-48">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            type="text"
            placeholder="Buscar tarjeta..."
            value={filtros.busqueda}
            onChange={(e) => setFiltros({ ...filtros, busqueda: e.target.value })}
            className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <select
          value={filtros.tipo}
          onChange={(e) => setFiltros({ ...filtros, tipo: e.target.value })}
          aria-label="Tipo"
          className="px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          {TIPOS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <select
          value={filtros.estado}
          onChange={(e) => setFiltros({ ...filtros, estado: e.target.value })}
          aria-label="Estado"
          className="px-3 py-2 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">Todas</option>
          <option value="activa">Activas</option>
          <option value="inactiva">Inactivas</option>
        </select>
      </div>

      {loading ? (
        <div className="text-center py-12 text-gray-500">Cargando...</div>
      ) : filtradas.length === 0 ? (
        <div className="text-center py-12">
          <CreditCard size={48} className="mx-auto text-gray-300 mb-3" />
          <p className="text-gray-500">{tarjetas.length ? "No hay tarjetas con esos filtros" : "Todavía no hay tarjetas cargadas"}</p>
        </div>
      ) : (
        <>
          {/* Desktop */}
          <div className="hidden lg:block bg-white rounded-2xl shadow-sm border border-gray-100 overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  <ThOrdenable campo="nombre" tabla={tabla} className="px-6 py-3">Tarjeta</ThOrdenable>
                  <ThOrdenable campo="tipo" tabla={tabla} className="px-6 py-3">Tipo</ThOrdenable>
                  <ThOrdenable campo="planes" tabla={tabla} className="px-6 py-3">Planes</ThOrdenable>
                  <ThOrdenable campo="estado" tabla={tabla} className="px-6 py-3">Estado</ThOrdenable>
                  <th className="px-6 py-3 text-xs font-medium text-gray-500 uppercase">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {tabla.filas.map((t) => (
                  <Fragment key={t.id}>
                  <tr className="hover:bg-gray-50 transition-[background-color]">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => alternarAbierta(t.id)}
                          aria-expanded={abiertas.has(t.id)}
                          aria-label={`${abiertas.has(t.id) ? "Ocultar" : "Ver"} planes de ${t.nombre}`}
                          className="p-1 text-gray-500 hover:text-gray-700"
                        >
                          {abiertas.has(t.id) ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                        <div className="w-9 h-9 bg-blue-100 rounded-full flex items-center justify-center text-blue-600">
                          <CreditCard size={16} />
                        </div>
                        <div>
                          <span className="font-medium text-gray-800">{t.nombre}</span>
                          {!t.activo && (
                            <span className="ml-2 px-1.5 py-0.5 bg-red-100 text-red-600 text-xs rounded-md">Inactiva</span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <Tipos t={t} />
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600 whitespace-nowrap">{resumenPlanes(t)}</td>
                    <td className="col-centro px-6 py-4">
                      <Estado activo={t.activo} />
                    </td>
                    <td className="col-acc px-6 py-4">
                      <MenuAcciones acciones={acciones(t)} />
                    </td>
                  </tr>
                  {abiertas.has(t.id) && (
                    <tr className="bg-gray-50/60">
                      <td colSpan={5} className="py-4">
                        <div className="ml-[4.5rem]">
                          <DetallePlanes t={t} onEditar={() => setModal(t)} />
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {/* Celular y tablet: tarjetas */}
          <div className="lg:hidden grid gap-3 sm:grid-cols-2">
            {tabla.filas.map((t) => (
              <div key={t.id} className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center text-blue-600">
                      <CreditCard size={18} />
                    </div>
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-gray-800">{t.nombre}</p>
                      {!t.activo && (
                        <span className="px-1.5 py-0.5 bg-red-100 text-red-600 text-xs rounded-md">Inactiva</span>
                      )}
                    </div>
                  </div>
                  <MenuAcciones acciones={acciones(t)} />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Tipos t={t} />
                  <Estado activo={t.activo} />
                  <span className="text-xs text-gray-500">{resumenPlanes(t)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => alternarAbierta(t.id)}
                  aria-expanded={abiertas.has(t.id)}
                  className="mt-3 inline-flex items-center gap-1 text-sm text-blue-600"
                >
                  {abiertas.has(t.id) ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  {abiertas.has(t.id) ? "Ocultar planes" : "Ver planes"}
                </button>
                {abiertas.has(t.id) && (
                  <div className="mt-3 pt-3 border-t border-gray-100">
                    <DetallePlanes t={t} onEditar={() => setModal(t)} />
                  </div>
                )}
              </div>
            ))}
          </div>

          <Paginacion
            nombre={["tarjeta", "tarjetas"]}
            total={tabla.total}
            porPagina={tabla.porPagina}
            paginaActual={tabla.pagina}
            onChange={tabla.setPagina}
          />
        </>
      )}

      {modal && (
        <TarjetaModal
          tarjeta={modal.id ? modal : null}
          onClose={() => setModal(null)}
          onSave={() => {
            setModal(null);
            cargar();
          }}
        />
      )}
    </div>
  );
}
