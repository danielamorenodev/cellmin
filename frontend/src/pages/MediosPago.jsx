import { useEffect, useState } from "react";
import { mensajeError, formatCurrency } from "../utils/helpers";
import { Plus, Edit, Trash2, ToggleLeft, CreditCard, PlusCircle, X, Percent } from "lucide-react";
import toast from "react-hot-toast";
import { confirmar } from "../utils/confirmar";
import { tarjetasService } from "../services/tarjetas.service";
import MenuAcciones from "../components/ui/MenuAcciones";
import InputNumero from "../components/ui/InputNumero";
import EncabezadoPagina from "../components/ui/EncabezadoPagina";
import Paginacion from "../components/ui/Paginacion";
import { useTabla } from "../hooks/useTabla";
import { preciosService } from "../services/precios.service";
import { MEDIOS_CONFIG as MEDIOS_CONTADO, textoAjuste } from "../utils/listaPrecios";
import { REDONDEOS, invalidarConfigCobro } from "../utils/cobro";

const CAMPO =
  "w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500";

const textoPlan = (p) =>
  `${p.cuotas === 1 ? "1 pago" : `${p.cuotas} cuotas`}${p.recargo > 0 ? ` +${p.recargo}%` : ""}`;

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

// Configuración → Medios de pago: tarjetas aceptadas y sus planes de cuotas
// Descuento o recargo de cada medio (contado y dólares en billete) sobre el
// precio de lista, y a cuánto se redondea lo cobrado. Se aplican al cobrar
// ventas y reparaciones y se ven en Ventas → Lista de precios (el crédito usa
// los planes de cada tarjeta).
function AjustesMedios() {
  const [guardados, setGuardados] = useState(null);
  const [form, setForm] = useState(null); // { efectivo: { tipo, pct }, ..., redondeo }
  const [guardando, setGuardando] = useState(false);

  const aForm = (a) => ({
    ...Object.fromEntries(
      MEDIOS_CONTADO.map((m) => {
        const v = Number(a[m.id]) || 0;
        return [m.id, { tipo: v < 0 ? "descuento" : v > 0 ? "recargo" : "ninguno", pct: Math.abs(v) }];
      }),
    ),
    redondeo: a.redondeo ?? 10,
  });
  useEffect(() => {
    preciosService
      .getAjustes()
      .then((a) => {
        setGuardados(a);
        setForm(aForm(a));
      })
      .catch(() => toast.error("Error al cargar los descuentos por medio de pago"));
  }, []);

  if (!form) return null;
  const valor = (f) => (f.tipo === "ninguno" ? 0 : (f.tipo === "descuento" ? -1 : 1) * (Number(f.pct) || 0));
  const datos = { ...Object.fromEntries(MEDIOS_CONTADO.map((m) => [m.id, valor(form[m.id])])), redondeo: Number(form.redondeo) };
  const cambio =
    MEDIOS_CONTADO.some((m) => datos[m.id] !== (Number(guardados[m.id]) || 0)) || datos.redondeo !== guardados.redondeo;
  const redondeoEj = (n, pct) => (pct && datos.redondeo ? Math.floor(n / datos.redondeo + 0.5) * datos.redondeo : n);
  const cambiar = (id, cambios) => setForm({ ...form, [id]: { ...form[id], ...cambios } });

  const guardar = async () => {
    for (const m of MEDIOS_CONTADO) {
      const f = form[m.id];
      if (f.tipo !== "ninguno" && !(Number(f.pct) > 0)) return toast.error(`Indicá el % de ${f.tipo} de ${m.label.toLowerCase()}`);
      if (f.tipo === "descuento" && Number(f.pct) > 90) return toast.error("El descuento no puede pasar del 90 %");
      if (f.tipo === "recargo" && Number(f.pct) > 300) return toast.error("El recargo no puede pasar del 300 %");
    }
    setGuardando(true);
    try {
      const a = await preciosService.guardarAjustes(datos);
      setGuardados(a);
      setForm(aForm(a));
      invalidarConfigCobro();
      toast.success("Descuentos guardados: ya se aplican al cobrar y en la lista de precios");
    } catch (error) {
      toast.error(mensajeError(error, "No se pudieron guardar los descuentos"));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4" aria-labelledby="titulo-ajustes">
      <div>
        <h2 id="titulo-ajustes" className="font-semibold text-gray-800 flex items-center gap-2">
          <Percent size={18} className="text-blue-600" /> Descuentos y recargos por medio de pago
        </h2>
        <p className="text-sm text-gray-500 mt-0.5">
          Se aplican solos al cobrar ventas y reparaciones, sobre el precio de lista (en un pago mixto, cada medio sobre la
          parte que paga), y se ven en <strong>Ventas → Lista de precios</strong>. El crédito usa el recargo de cada plan de
          cuotas de las tarjetas (abajo). Los productos marcados «No aplica descuento por medio de pago» no llevan descuento.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {MEDIOS_CONTADO.map((m) => {
          const f = form[m.id];
          const ej = m.id === "usd" ? 100 * (1 + valor(f) / 100) : redondeoEj(99990 * (1 + valor(f) / 100), valor(f));
          return (
            <div key={m.id} className="rounded-xl border border-gray-200 p-3 space-y-2">
              <p className="text-sm font-medium text-gray-700">{m.label}</p>
              <div className="flex gap-2">
                <select
                  value={f.tipo}
                  onChange={(e) => cambiar(m.id, { tipo: e.target.value })}
                  aria-label={`Ajuste de ${m.label.toLowerCase()}`}
                  className={`${CAMPO} flex-1`}
                >
                  <option value="ninguno">Sin ajuste</option>
                  <option value="descuento">Descuento</option>
                  <option value="recargo">Recargo</option>
                </select>
                {f.tipo !== "ninguno" && (
                  <div className="relative w-24">
                    <InputNumero
                      value={f.pct}
                      onChange={(v) => cambiar(m.id, { pct: v === "" ? "" : v })}
                      aria-label={`Porcentaje de ${f.tipo} de ${m.label.toLowerCase()}`}
                      className={`${CAMPO} pr-7 text-right`}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">%</span>
                  </div>
                )}
              </div>
              <p className="text-xs text-gray-500">
                Ej.: lista {m.id === "usd" ? "US$ 100" : formatCurrency(99990)} →{" "}
                <strong className="text-gray-700">{m.id === "usd" ? `US$ ${ej.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : formatCurrency(ej)}</strong>
                {textoAjuste(valor(f)) && ` (${textoAjuste(valor(f))})`}
              </p>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="text-sm text-gray-700">
          <span className="block font-medium mb-1">Redondeo de lo cobrado con descuento o recargo</span>
          <select
            value={form.redondeo}
            onChange={(e) => setForm({ ...form, redondeo: Number(e.target.value) })}
            aria-label="Redondeo"
            className={CAMPO}
          >
            {REDONDEOS.map((r) => (
              <option key={r} value={r}>
                {r ? `A los ${formatCurrency(r).replace(",00", "")} más cercanos` : "Sin redondeo (con centavos)"}
              </option>
            ))}
          </select>
          <span className="block text-xs text-gray-500 mt-1">Solo en pesos; los dólares van con centavos.</span>
        </label>
        <button
          type="button"
          onClick={guardar}
          disabled={!cambio || guardando}
          className="px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 text-sm font-medium"
        >
          {guardando ? "Guardando..." : "Guardar descuentos"}
        </button>
      </div>
    </section>
  );
}

export default function MediosPago() {
  const [tarjetas, setTarjetas] = useState([]);
  const tabla = useTabla(tarjetas, { porPagina: 12, ordenInicial: { campo: "nombre", dir: "asc" } });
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
        subtitulo="Descuentos por medio de pago, y tarjetas que se aceptan con sus planes de cuotas."
      >
        <button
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

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {tabla.filas.map((t) => (
            <div
              key={t.id}
              className={`bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3 ${t.activo ? "" : "opacity-60"}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                    <CreditCard size={18} />
                  </div>
                  <div>
                    <p className="font-semibold text-gray-800">{t.nombre}</p>
                    <p className="text-xs text-gray-500">
                      {[t.debito && "Débito", t.credito && "Crédito"].filter(Boolean).join(" y ")}
                      {!t.activo && " · Inactiva"}
                    </p>
                  </div>
                </div>
                <MenuAcciones acciones={acciones(t)} />
              </div>
              {t.credito && (
                <div className="flex flex-wrap gap-1.5">
                  {t.planes.map((p) => (
                    <span
                      key={p.cuotas}
                      className={`px-2 py-0.5 rounded-md text-xs ${
                        p.recargo > 0 ? "bg-orange-50 text-orange-700" : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {textoPlan(p)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
          {tarjetas.length === 0 && (
            <p className="text-sm text-gray-500">Todavía no hay tarjetas cargadas.</p>
          )}
        </div>
      )}
      <Paginacion nombre={["tarjeta", "tarjetas"]}
        total={tabla.total}
        porPagina={tabla.porPagina}
        paginaActual={tabla.pagina}
        onChange={tabla.setPagina}
      />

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
