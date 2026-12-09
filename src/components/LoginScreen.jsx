import { LogIn, ShieldCheck, Users } from "lucide-react";
import { isFirebaseConfigured } from "../services/firebase";
import Field from "./ui/Field.jsx";

// Tela de login extraída de App.jsx sem mudar comportamento, textos,
// regras de acesso ou o fluxo de autenticação.
export default function LoginScreen({ LOGO, email, setEmail, password, setPassword, login, loginError }) {
  return (
    <main className="fleet-login-page">
      <section className="fleet-login-visual">
        <div className="fleet-login-brand">
          <img src={LOGO} alt="EIXO SP" />
          <span>GESTÃO DE FROTAS</span>
        </div>
        <div className="fleet-login-visual-copy">
          <span className="fleet-login-kicker">
            <i /> CENTRAL DE GESTÃO OPERACIONAL
          </span>
          <h1>
            Gestão de frota
            <br />
            <em>Eixo SP</em>
          </h1>
          <p>Mais controle, informação e eficiência para movimentar nossa operação.</p>
        </div>
        <div className="fleet-login-art" aria-hidden="true">
          <div className="fleet-login-orbit orbit-one" />
          <div className="fleet-login-orbit orbit-two" />
          <div className="fleet-login-road">
            <span />
            <span />
            <span />
          </div>
          <div className="fleet-login-vehicle">
            <div className="vehicle-window" />
            <div className="vehicle-wheel wheel-left" />
            <div className="vehicle-wheel wheel-right" />
          </div>
          <div className="fleet-login-stat stat-one">
            <b>+</b>
            <span>CONTROLE</span>
          </div>
          <div className="fleet-login-stat stat-two">
            <b>24/7</b>
            <span>VISIBILIDADE</span>
          </div>
        </div>
        <div className="fleet-login-footer">
          EIXO SP <span>•</span> GESTÃO INTEGRADA DE FROTAS
        </div>
      </section>
      <section className="fleet-login-panel">
        <form className="fleet-login-card" onSubmit={login}>
          <div className="fleet-login-mobile-brand">
            <img src={LOGO} alt="EIXO SP" />
          </div>
          <div className="fleet-login-icon">
            <ShieldCheck size={25} />
          </div>
          <span className="fleet-login-overline">ACESSO À PLATAFORMA</span>
          <h2>Bem-vindo</h2>
          <p>Entre com sua matrícula e senha para continuar.</p>
          <label className="fleet-login-field">
            <span>Matrícula</span>
            <div>
              <Users size={17} />
              <input type="text" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Sua matrícula" required />
            </div>
          </label>
          <label className="fleet-login-field">
            <span>Senha</span>
            <div>
              <ShieldCheck size={17} />
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Digite sua senha" required />
            </div>
          </label>
          {loginError && (
            <div className="fleet-login-error" role="alert">
              {loginError}
            </div>
          )}
          <button className="fleet-login-submit" type="submit" disabled={!isFirebaseConfigured}>
            <span>Entrar na plataforma</span>
            <LogIn size={18} />
          </button>
          <div className="fleet-login-secure">
            <ShieldCheck size={15} />
            <span>Acesso protegido e autenticado pelo Firebase</span>
          </div>
          {!isFirebaseConfigured && <div className="fleet-login-error">Serviço de autenticação indisponível no momento.</div>}
        </form>
        <div className="fleet-login-panel-footer">© {new Date().getFullYear()} Eixo SP · Uso interno</div>
      </section>
    </main>
  );
}

// O modal de login (reaberto dentro do app) continua em App.jsx, pois
// depende do estado local de login; Field é o componente partilhado.
export { Field };
