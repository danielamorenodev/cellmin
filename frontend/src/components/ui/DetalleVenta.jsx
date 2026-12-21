import { Link } from "react-router-dom";
import { Repeat } from "lucide-react";
import { desgloseCambio, estadoVenta } from "../../utils/devoluciones";
import {
  formatCurrency,
  formatDateTime,
  parsearMetodoPago,
  describirPago,
  SUCURSALES,
} from "../../utils/helpers";

function Dato({ titulo, valor }) {
  return (
    <div>
      <p className="text-xs font-medium text-gray-500 uppercase mb-1">
        {titulo}
      </p>
      <p className="text-sm text-gray-800">{valor}</p>
    </div>
  );
}

export default function DetalleVenta({ venta, cliente }) {
  const pago = parsearMetodoPago(venta.metodo_pago);
  const pagoUSD = describirPago(venta);
  const sucursal =
    SUCURSALES.find((s) => s.value === venta.sucursal)?.label ||
    venta.sucursal ||
    "-";
  const subtotalItems =
    venta.items?.reduce((acc, item) => acc + (item.subtotal || 0), 0) || 0;
  const descuento = venta.descuento || 0;
  const interes = venta.total - (subtotalItems - descuento);

  return (
    <div className="space-y-6">
      {venta.cambio_de && (
        <p className="flex items-center gap-2 text-sm text-blue-800 bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5">
          <Repeat size={16} className="shrink-0" />
          <span>
            Cambio de la venta{" "}
            <Link to={`/ventas/${venta.cambio_de.venta_id}`} className="font-medium underline">
              {venta.cambio_de.numero_venta}
            </Link>
            {desgloseCambio(venta) && (
              <span className="block text-xs text-blue-700">{desgloseCambio(venta, { conNumero: false })}</span>
            )}
          </span>
        </p>
      )}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Dato
          titulo="Fecha"
          valor={venta.fecha ? formatDateTime(venta.fecha) : "-"}
        />
        <Dato
          titulo="Cliente"
          valor={
            cliente
              ? `${cliente.nombre} ${cliente.apellido || ""}`
              : "Consumidor final"
          }
        />
        <Dato titulo="Sucursal" valor={sucursal} />
        <div>
          <p className="text-xs font-medium text-gray-500 uppercase mb-1">
            Estado
          </p>
          <span className={`px-2 py-1 rounded-lg text-xs font-medium ${estadoVenta(venta).color}`}>
            {estadoVenta(venta).texto}
          </span>
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-100">
            <tr>
              <th className="text-center px-4 py-2 text-xs font-medium text-gray-500">
                Producto
              </th>
              <th className="text-center px-4 py-2 text-xs font-medium text-gray-500">
                Cantidad
              </th>
              <th className="text-center px-4 py-2 text-xs font-medium text-gray-500">
                Precio unit.
              </th>
              <th className="text-center px-4 py-2 text-xs font-medium text-gray-500">
                Subtotal
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {venta.items?.map((item, i) => (
              <tr key={i} className="bg-white">
                <td className="px-4 py-2 font-medium text-gray-700">
                  {item.nombre_producto}
                  {item.imeis?.length > 0 && (
                    <p className="text-xs font-normal font-mono text-gray-500">
                      IMEI: {item.imeis.join(", ")}
                    </p>
                  )}
                </td>
                <td className="col-num px-4 py-2 text-gray-600">{item.cantidad}</td>
                <td className="col-num px-4 py-2 text-gray-600">
                  {formatCurrency(item.precio_unitario)}
                  {item.precio_lista != null && (
                    <span className="block text-xs text-gray-400" title="El precio se cambió al vender">
                      Lista: <span className="line-through">{formatCurrency(item.precio_lista)}</span>
                    </span>
                  )}
                </td>
                <td className="col-num px-4 py-2 font-medium text-gray-700">
                  {formatCurrency(item.subtotal)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-gray-50 rounded-xl p-4 space-y-2">
          <p className="text-sm font-medium text-gray-700">
            Método de pago {pago.esMixto && "(mixto)"}
          </p>
          {(pagoUSD.partes || pago.partes).map((p, i) => (
            <div key={i} className="flex justify-between text-sm">
              <span className="text-gray-600">{p.metodo}</span>
              {p.monto && (
                <span className="font-medium text-gray-800">{p.monto}</span>
              )}
            </div>
          ))}
          {pagoUSD.vuelto > 0 && (
            <div className="flex justify-between text-sm border-t border-gray-200 pt-2">
              <span className="text-gray-600">Vuelto entregado (en pesos)</span>
              <span className="font-medium text-gray-800">
                {formatCurrency(pagoUSD.vuelto)}
              </span>
            </div>
          )}
        </div>

        <div className="bg-gray-50 rounded-xl p-4 space-y-2">
          <div className="flex justify-between text-sm text-gray-600">
            <span>Subtotal (precio de lista)</span>
            <span>{formatCurrency(subtotalItems)}</span>
          </div>
          {descuento > 0 && (
            <div className="flex justify-between text-sm text-green-700">
              <span>Descuento por medio de pago</span>
              <span>- {formatCurrency(descuento)}</span>
            </div>
          )}
          {interes > 0.01 && (
            <div className="flex justify-between text-sm text-orange-500">
              <span>{venta.recargo_tarjeta > 0 ? "Recargos (medio de pago y tarjeta)" : "Recargo por medio de pago"}</span>
              <span>+ {formatCurrency(interes)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-gray-800 text-lg border-t border-gray-200 pt-2">
            <span>Total</span>
            <span>{formatCurrency(venta.total)}</span>
          </div>
        </div>
      </div>

      {venta.notas && (
        <div>
          <p className="text-xs font-medium text-gray-500 uppercase mb-1">
            Notas
          </p>
          <p className="text-sm text-gray-700">{venta.notas}</p>
        </div>
      )}
    </div>
  );
}
