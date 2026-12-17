// Datos de cada local para tickets, órdenes, comprobantes y mensajes.
// Es el único lugar del frontend con la dirección de las sucursales
// (en el servidor: backend/app/utils/comprobantes.py, SUCURSALES).
export const LOCALES = {
  sucursal_1: {
    nombre: "Cellmin — General Paz",
    direccion: "25 de Mayo 1337",
    barrio: "General Paz",
  },
  sucursal_2: {
    nombre: "Cellmin — Nueva Córdoba",
    direccion: "Ituzaingó 687",
    barrio: "Nueva Córdoba",
  },
};

export const localDe = (sucursal) => LOCALES[sucursal] || LOCALES.sucursal_1;
