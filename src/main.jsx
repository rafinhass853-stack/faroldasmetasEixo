import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./styles.css";
import "./styles/design-system.css";
import "./experience.css";

class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { erro: null }; }
  static getDerivedStateFromError(erro) { return { erro }; }
  componentDidCatch(erro) { console.error("Farol:", erro); }
  render() {
    if (this.state.erro) {
      return (
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#f8fafc", padding: 24 }}>
          <div style={{ background: "#fff", borderRadius: 20, padding: 32, maxWidth: 520, textAlign: "center", boxShadow: "0 18px 40px rgba(16,29,66,.12)" }}>
            <h2 style={{ color: "#101d42", marginTop: 0 }}>Algo travou nesta tela</h2>
            <p style={{ color: "#475569" }}>Atualize a página. Se continuar, volte para a Central e tente de novo.</p>
            <button type="button" onClick={() => window.location.reload()}
              style={{ background: "#101d42", color: "#FFD700", border: "none", borderRadius: 999, padding: "10px 22px", fontWeight: 800, cursor: "pointer" }}>
              Atualizar página
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode><ErrorBoundary><App /></ErrorBoundary></React.StrictMode>
);
