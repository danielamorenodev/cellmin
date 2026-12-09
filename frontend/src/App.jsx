import { Routes, Route, Navigate } from "react-router-dom";
import AlineacionTablas from "./components/ui/AlineacionTablas";
import Confirmacion from "./components/ui/Confirmacion";
import ProtegerFormularios from "./components/ui/ProtegerFormularios";
import { useAuth } from "./context/AuthContext";
import Layout from "./components/layout/Layout";
import Login from "./pages/Login";
import RecuperarClave from "./pages/RecuperarClave";
import Dashboard from "./pages/Dashboard";
import Clientes from "./pages/Clientes";
import NotFound from "./pages/NotFound";
import Productos from "./pages/Productos";
import Stock from "./pages/Stock";
import Remitos from "./pages/Remitos";
import Compras from "./pages/Compras";
import CompraDetalle from "./pages/CompraDetalle";
import Ventas from "./pages/Ventas";
import VentaDetalle from "./pages/VentaDetalle";
import Caja from "./pages/Caja";
import ListaPrecios from "./pages/ListaPrecios";
import Reparaciones from "./pages/Reparaciones";
import ReparacionDetalle from "./pages/ReparacionDetalle";
import Usuarios from "./pages/Usuarios";
import Reportes from "./pages/Reportes";
import Dolar from "./pages/Dolar";
import MediosPago from "./pages/MediosPago";
import MarcasModelos from "./pages/MarcasModelos";
import RegistroActividad from "./pages/RegistroActividad";

function PrivateRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading)
    return (
      <div className="min-h-screen bg-gray-900 flex items-center justify-center">
        <div className="text-white">Cargando...</div>
      </div>
    );
  return user ? children : <Navigate to="/login" />;
}

function PrivateLayout({ children }) {
  return (
    <PrivateRoute>
      <Layout>{children}</Layout>
    </PrivateRoute>
  );
}

export default function App() {
  return (
    <>
      <Confirmacion />
      <AlineacionTablas />
      <ProtegerFormularios />
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/recuperar" element={<RecuperarClave />} />
      <Route path="/" element={<Navigate to="/dashboard" />} />
      <Route
        path="/dashboard"
        element={
          <PrivateLayout>
            <Dashboard />
          </PrivateLayout>
        }
      />
      <Route
        path="/clientes"
        element={
          <PrivateLayout>
            <Clientes />
          </PrivateLayout>
        }
      />
      <Route path="/categorias" element={<Navigate to="/productos?vista=categorias" replace />} />
      <Route
        path="/productos"
        element={
          <PrivateLayout>
            <Productos />
          </PrivateLayout>
        }
      />
      <Route path="/proveedores" element={<Navigate to="/compras?vista=proveedores" replace />} />
      <Route path="/stock" element={<Navigate to="/productos" replace />} />
      <Route
        path="/movimientos"
        element={
          <PrivateLayout>
            <Stock />
          </PrivateLayout>
        }
      />
      <Route
        path="/remitos"
        element={
          <PrivateLayout>
            <Remitos />
          </PrivateLayout>
        }
      />
      <Route
        path="/compras"
        element={
          <PrivateLayout>
            <Compras />
          </PrivateLayout>
        }
      />
      <Route
        path="/compras/:id"
        element={
          <PrivateLayout>
            <CompraDetalle />
          </PrivateLayout>
        }
      />
      <Route
        path="/ventas"
        element={
          <PrivateLayout>
            <Ventas />
          </PrivateLayout>
        }
      />
      <Route
        path="/ventas/:id"
        element={
          <PrivateLayout>
            <VentaDetalle />
          </PrivateLayout>
        }
      />
      <Route
        path="/precios"
        element={
          <PrivateLayout>
            <ListaPrecios />
          </PrivateLayout>
        }
      />
      <Route
        path="/caja"
        element={
          <PrivateLayout>
            <Caja />
          </PrivateLayout>
        }
      />
      <Route
        path="/reparaciones"
        element={
          <PrivateLayout>
            <Reparaciones />
          </PrivateLayout>
        }
      />
      <Route
        path="/reparaciones/:id"
        element={
          <PrivateLayout>
            <ReparacionDetalle />
          </PrivateLayout>
        }
      />
      <Route path="/tipos-reparacion" element={<Navigate to="/reparaciones?vista=tipos" replace />} />
      <Route
        path="/usuarios"
        element={
          <PrivateLayout>
            <Usuarios />
          </PrivateLayout>
        }
      />
      <Route
        path="/reportes"
        element={
          <PrivateLayout>
            <Reportes />
          </PrivateLayout>
        }
      />
      <Route
        path="/dolar"
        element={
          <PrivateLayout>
            <Dolar />
          </PrivateLayout>
        }
      />
      <Route
        path="/medios-pago"
        element={
          <PrivateLayout>
            <MediosPago />
          </PrivateLayout>
        }
      />
      <Route
        path="/marcas"
        element={
          <PrivateLayout>
            <MarcasModelos />
          </PrivateLayout>
        }
      />
      <Route
        path="/actividad"
        element={
          <PrivateLayout>
            <RegistroActividad />
          </PrivateLayout>
        }
      />
      <Route path="*" element={<NotFound />} />
    </Routes>
    </>
  );
}
