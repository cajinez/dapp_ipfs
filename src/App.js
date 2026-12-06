import React, { useEffect, useState } from "react";
import "./App.css";
import { create } from "kubo-rpc-client";
import { ethers } from "ethers";
import { Buffer } from "buffer";
import logo from "./ethereumLogo.png";
import { addresses, abis } from "./contracts";

// constantes de la red de pruebas y del nodo ipfs local
const SEPOLIA_ID = 11155111;
const IPFS_API = "/ip4/127.0.0.1/tcp/5001";
const IPFS_GATEWAY = "http://127.0.0.1:8080/ipfs/";

// nombres de los estados del enum State en el contrato
const ESTADOS = [
  "Sin estado",
  "Financiado",
  "Enviado",
  "Completado",
  "Reembolsado",
  "En disputa",
  "Resuelto",
];

// acorta direcciones 0x1234...abcd para leerlas mejor
const shortAddr = (a) => (a ? `${a.slice(0, 6)}...${a.slice(-4)}` : "");

// sube un archivo al nodo ipfs en docker y devuelve su cid
async function subirArchivoIPFS(archivo) {
  const buffer = Buffer.from(await archivo.arrayBuffer());
  const client = create(IPFS_API);
  const res = await client.add(buffer);
  const cid = res.cid.toString();

  // lo copiamos a files para verlo en el panel web de ipfs (si ya existe no falla)
  try {
    await client.files.cp(`/ipfs/${cid}`, `/${cid}`);
  } catch (e) {
    const msg = String(e.message || "").toLowerCase();
    if (!msg.includes("already exists") && !msg.includes("already has entry")) {
      throw e;
    }
  }
  return cid;
}

function App() {
  const [account, setAccount] = useState("");
  const [chainId, setChainId] = useState(null);
  const [arbiter, setArbiter] = useState("");
  const [confirmWindow, setConfirmWindow] = useState(0);
  const [credit, setCredit] = useState("0");
  const [deals, setDeals] = useState([]);

  const [filtro, setFiltro] = useState("todos");
  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState("");
  const [error, setError] = useState("");
  const [spinning, setSpinning] = useState(true);

  // campos del formulario para crear un trato
  const [seller, setSeller] = useState("");
  const [amount, setAmount] = useState("0.001");
  const [shipSeconds, setShipSeconds] = useState("300");
  const [dealFile, setDealFile] = useState(null);

  // archivos temporales para envio y disputa (guardados por id de trato)
  const [shipFiles, setShipFiles] = useState({});
  const [disputeFiles, setDisputeFiles] = useState({});

  const hasMetaMask = typeof window !== "undefined" && Boolean(window.ethereum);

  // devuelve la instancia del contrato lista para leer o escribir
  function getContract(conFirma = false) {
    const provider = new ethers.providers.Web3Provider(window.ethereum);
    const signerOrProvider = conFirma ? provider.getSigner() : provider;
    return new ethers.Contract(addresses.escrow, abis.escrow, signerOrProvider);
  }

  // lee de sepolia el arbitro, nuestro saldo retirable y todos los tratos
  async function cargarDatos(cuentaActual) {
    if (!window.ethereum || !cuentaActual) return;
    setLoading(true);
    setError("");

    try {
      const provider = new ethers.providers.Web3Provider(window.ethereum);
      const net = await provider.getNetwork();
      setChainId(net.chainId);

      if (net.chainId !== SEPOLIA_ID) {
        setDeals([]);
        setLoading(false);
        return;
      }

      const contract = getContract(false);
      const arb = await contract.arbiter();
      const win = await contract.confirmWindow();
      const saldo = await contract.credits(cuentaActual);
      const total = (await contract.nextDealId()).toNumber();

      setArbiter(arb);
      setConfirmWindow(Number(win));
      setCredit(ethers.utils.formatEther(saldo));

      const lista = [];
      for (let i = total - 1; i >= 0; i -= 1) {
        const d = await contract.deals(i);
        lista.push({
          id: i,
          buyer: d.buyer,
          seller: d.seller,
          amount: ethers.utils.formatEther(d.amount),
          state: Number(d.state),
          deadline: Number(d.deadline),
          shippedAt: Number(d.shippedAt),
          descriptionCid: d.descriptionCid,
          shippingCid: d.shippingCid,
          disputeCid: d.disputeCid,
        });
      }
      setDeals(lista);
    } catch (err) {
      setError(err.reason || err.message || "Error leyendo el contrato");
    } finally {
      setLoading(false);
    }
  }

  // pide permiso a metamask para conectar la cuenta activa
  async function conectarWallet() {
    setError("");
    try {
      const accs = await window.ethereum.request({
        method: "eth_requestAccounts",
      });
      if (accs[0]) {
        setAccount(accs[0]);
        cargarDatos(accs[0]);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  // abre el selector de metamask para autorizar y cambiar entre las 3 cuentas
  async function cambiarCuenta() {
    setError("");
    try {
      await window.ethereum.request({
        method: "wallet_requestPermissions",
        params: [{ eth_accounts: {} }],
      });
      const accs = await window.ethereum.request({ method: "eth_accounts" });
      if (accs[0]) {
        setAccount(accs[0]);
        cargarDatos(accs[0]);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  // se ejecuta al abrir la pagina y escucha cambios de cuenta o red en metamask
  useEffect(() => {
    if (!window.ethereum) return undefined;

    window.ethereum.request({ method: "eth_accounts" }).then((accs) => {
      if (accs[0]) {
        setAccount(accs[0]);
        cargarDatos(accs[0]);
      }
    });

    const onAccountsChanged = (accs) => {
      const nueva = accs[0] || "";
      setAccount(nueva);
      setInfo("");
      if (nueva) cargarDatos(nueva);
      else setDeals([]);
    };

    const onChainChanged = () => window.location.reload();

    window.ethereum.on("accountsChanged", onAccountsChanged);
    window.ethereum.on("chainChanged", onChainChanged);

    return () => {
      window.ethereum.removeListener("accountsChanged", onAccountsChanged);
      window.ethereum.removeListener("chainChanged", onChainChanged);
    };
  }, []);

  // funcion auxiliar para lanzar cualquier transaccion del contrato y recargar
  async function ejecutarTx(texto, accion) {
    setError("");
    setInfo(`${texto}: confirma en MetaMask...`);
    try {
      const tx = await accion();
      setInfo(`${texto}: esperando confirmacion en Sepolia...`);
      await tx.wait();
      setInfo(`${texto}: completado.`);
      await cargarDatos(account);
    } catch (err) {
      setInfo("");
      setError(err.reason || err.message || "Transaccion cancelada o fallida");
    }
  }

  // crear un trato nuevo subiendo antes el documento del acuerdo a ipfs
  async function handleCreateDeal(e) {
    e.preventDefault();
    setError("");

    if (!ethers.utils.isAddress(seller.trim())) {
      setError("La direccion del vendedor no es valida.");
      return;
    }
    if (!dealFile) {
      setError("Adjunta un archivo de acuerdo o captura del anuncio.");
      return;
    }

    try {
      setInfo("Subiendo archivo a IPFS...");
      const cid = await subirArchivoIPFS(dealFile);
      await ejecutarTx("Crear trato", () =>
        getContract(true).createDeal(seller.trim(), cid, Number(shipSeconds), {
          value: ethers.utils.parseEther(amount),
        }),
      );
      setSeller("");
      setDealFile(null);
      e.target.reset();
    } catch (err) {
      setInfo("");
      setError(err.message);
    }
  }

  // marcar enviado (el justificante de envio en ipfs es opcional)
  async function handleMarkShipped(id) {
    setError("");
    try {
      let cid = "";
      if (shipFiles[id]) {
        setInfo("Subiendo justificante de envio a IPFS...");
        cid = await subirArchivoIPFS(shipFiles[id]);
      }
      await ejecutarTx(`Marcar enviado #${id}`, () =>
        getContract(true).markShipped(id, cid),
      );
    } catch (err) {
      setInfo("");
      setError(err.message);
    }
  }

  // abrir disputa subiendo la prueba para el arbitro a ipfs
  async function handleOpenDispute(id) {
    if (!disputeFiles[id]) {
      setError("Tienes que adjuntar un archivo de prueba para abrir disputa.");
      return;
    }
    try {
      setInfo("Subiendo prueba de disputa a IPFS...");
      const cid = await subirArchivoIPFS(disputeFiles[id]);
      await ejecutarTx(`Abrir disputa #${id}`, () =>
        getContract(true).openDispute(id, cid),
      );
    } catch (err) {
      setInfo("");
      setError(err.message);
    }
  }

  const esArbitro =
    account && arbiter && account.toLowerCase() === arbiter.toLowerCase();
  const redMal = account && chainId && chainId !== SEPOLIA_ID;
  const ahora = Math.floor(Date.now() / 1000);

  // filtra la lista segun la pestana elegida
  const tratosFiltrados = deals.filter((d) => {
    const me = account.toLowerCase();
    if (filtro === "comprador") return d.buyer.toLowerCase() === me;
    if (filtro === "vendedor") return d.seller.toLowerCase() === me;
    if (filtro === "disputas") return d.state === 5;
    return true;
  });

  return (
    <div className="App">
      <main className="App-header">
        <header className="top-bar">
          <div className="brand">
            <button
              type="button"
              className="logo-btn"
              onClick={() => setSpinning(!spinning)}
              aria-label={
                spinning ? "Pausar giro del logo" : "Reanudar giro del logo"
              }
              title="Clic para pausar o reanudar el giro"
            >
              <img
                src={logo}
                width="48"
                height="48"
                fetchPriority="high"
                className={`App-logo ${spinning ? "spinning" : ""}`}
                alt="Logo Ethereum"
              />
            </button>
            <div>
              <h1>EscrowMarket IPFS</h1>
              <div className="small-text">
                Contrato:{" "}
                <span className="mono">{shortAddr(addresses.escrow)}</span>
              </div>
            </div>
          </div>

          <div className="row">
            {!hasMetaMask ? (
              <span className="badge">Sin MetaMask</span>
            ) : !account ? (
              <button
                type="button"
                className="btn btn-main"
                onClick={conectarWallet}
              >
                Conectar MetaMask
              </button>
            ) : (
              <>
                <span className="mono">
                  {shortAddr(account)} {esArbitro ? "(Arbitro)" : ""}
                </span>
                <button type="button" className="btn" onClick={cambiarCuenta}>
                  Cambiar cuenta
                </button>
                <button
                  type="button"
                  className="btn btn-main"
                  disabled={Number(credit) === 0 || redMal}
                  onClick={() =>
                    ejecutarTx("Retirar saldo", () =>
                      getContract(true).withdraw(),
                    )
                  }
                >
                  Retirar ({credit} ETH)
                </button>
              </>
            )}
          </div>
        </header>

        {!hasMetaMask && (
          <div className="msg msg-err" role="alert">
            No se detecta MetaMask en este navegador. Abre localhost:3000 en
            Chrome con MetaMask.
          </div>
        )}

        {redMal && (
          <div className="msg msg-err" role="alert">
            Cambia MetaMask a la red de pruebas Sepolia para usar la aplicacion.
          </div>
        )}

        {error && (
          <div className="msg msg-err" role="alert">
            {error}
          </div>
        )}
        {info && (
          <div className="msg msg-ok" role="status">
            {info}
          </div>
        )}

        {hasMetaMask && account && !redMal && (
          <>
            {/* seccion 1: crear trato */}
            <section className="box">
              <h2>Crear nuevo trato</h2>
              {esArbitro ? (
                <p className="small-text">
                  Estas conectado como Arbitro. Usa la pestana Disputas para
                  resolver casos.
                </p>
              ) : (
                <form className="deal-form" onSubmit={handleCreateDeal}>
                  <div>
                    <label htmlFor="seller">Direccion del vendedor</label>
                    <input
                      id="seller"
                      type="text"
                      placeholder="0x..."
                      value={seller}
                      onChange={(e) => setSeller(e.target.value)}
                      required
                    />
                  </div>

                  <div className="row">
                    <div>
                      <label htmlFor="amount">Importe (ETH)</label>
                      <input
                        id="amount"
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="shipSeconds">
                        Plazo de envio (segundos)
                      </label>
                      <input
                        id="shipSeconds"
                        type="number"
                        min="30"
                        value={shipSeconds}
                        onChange={(e) => setShipSeconds(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="dealFile">
                      Acuerdo o captura del anuncio pactado (se guarda en IPFS)
                    </label>
                    <input
                      id="dealFile"
                      type="file"
                      onChange={(e) => setDealFile(e.target.files[0] || null)}
                      required
                    />
                  </div>

                  <button type="submit" className="btn btn-main">
                    Depositar ETH y crear trato
                  </button>
                </form>
              )}
            </section>

            {/* seccion 2: listado de tratos */}
            <section className="box">
              <div className="deal-head">
                <h2>Tratos registrados</h2>
                <button
                  type="button"
                  className="btn"
                  disabled={loading}
                  onClick={() => cargarDatos(account)}
                >
                  {loading ? "Cargando..." : "Recargar"}
                </button>
              </div>

              <div className="tabs">
                <button
                  type="button"
                  className={`btn ${filtro === "todos" ? "btn-main" : ""}`}
                  onClick={() => setFiltro("todos")}
                >
                  Todos ({deals.length})
                </button>
                <button
                  type="button"
                  className={`btn ${filtro === "comprador" ? "btn-main" : ""}`}
                  onClick={() => setFiltro("comprador")}
                >
                  Comprador
                </button>
                <button
                  type="button"
                  className={`btn ${filtro === "vendedor" ? "btn-main" : ""}`}
                  onClick={() => setFiltro("vendedor")}
                >
                  Vendedor
                </button>
                <button
                  type="button"
                  className={`btn ${filtro === "disputas" ? "btn-main" : ""}`}
                  onClick={() => setFiltro("disputas")}
                >
                  Disputas
                </button>
              </div>

              {loading && deals.length === 0 ? (
                <p className="small-text">Cargando tratos desde Sepolia...</p>
              ) : tratosFiltrados.length === 0 ? (
                <p className="small-text">
                  No hay tratos en esta vista todavia.
                </p>
              ) : (
                tratosFiltrados.map((d) => {
                  const me = account.toLowerCase();
                  const isBuyer = d.buyer.toLowerCase() === me;
                  const isSeller = d.seller.toLowerCase() === me;
                  const envioCaducado = ahora > d.deadline;
                  const confirmCaducada =
                    d.shippedAt > 0 && ahora > d.shippedAt + confirmWindow;

                  return (
                    <article key={d.id} className="deal-card">
                      <div className="deal-head">
                        <div>
                          <strong>Trato #{d.id}</strong>
                          <span className="badge">{ESTADOS[d.state]}</span>
                        </div>
                        <strong>{d.amount} ETH</strong>
                      </div>

                      <div className="small-text mono">
                        Comprador: {shortAddr(d.buyer)} | Vendedor:{" "}
                        {shortAddr(d.seller)}
                      </div>

                      {/* enlaces a los archivos guardados en ipfs */}
                      <div className="links">
                        <a
                          href={`${IPFS_GATEWAY}${d.descriptionCid}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Ver acuerdo (IPFS)
                        </a>
                        {d.shippingCid && (
                          <a
                            href={`${IPFS_GATEWAY}${d.shippingCid}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Ver envio (IPFS)
                          </a>
                        )}
                        {d.disputeCid && (
                          <a
                            href={`${IPFS_GATEWAY}${d.disputeCid}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Ver prueba disputa (IPFS)
                          </a>
                        )}
                      </div>

                      {/* acciones cuando esta Financiado (1) */}
                      {d.state === 1 && isSeller && (
                        <div className="inline-box">
                          <label htmlFor={`ship-${d.id}`}>
                            Justificante de envio (opcional, IPFS)
                          </label>
                          <input
                            id={`ship-${d.id}`}
                            type="file"
                            onChange={(e) =>
                              setShipFiles({
                                ...shipFiles,
                                [d.id]: e.target.files[0] || null,
                              })
                            }
                          />
                          <div className="row">
                            <button
                              type="button"
                              className="btn btn-main"
                              disabled={envioCaducado}
                              onClick={() => handleMarkShipped(d.id)}
                            >
                              Marcar enviado
                            </button>
                            <button
                              type="button"
                              className="btn"
                              onClick={() =>
                                ejecutarTx(`Cancelar #${d.id}`, () =>
                                  getContract(true).cancelDeal(d.id),
                                )
                              }
                            >
                              Cancelar trato
                            </button>
                          </div>
                        </div>
                      )}

                      {d.state === 1 && isBuyer && (
                        <div className="inline-box">
                          <button
                            type="button"
                            className="btn"
                            disabled={!envioCaducado}
                            onClick={() =>
                              ejecutarTx(`Reembolso #${d.id}`, () =>
                                getContract(true).claimRefund(d.id),
                              )
                            }
                          >
                            Reclamar reembolso
                          </button>
                        </div>
                      )}

                      {/* acciones cuando esta Enviado (2) */}
                      {d.state === 2 && (isBuyer || isSeller) && (
                        <div className="inline-box">
                          <div className="row">
                            {isBuyer && (
                              <button
                                type="button"
                                className="btn btn-main"
                                onClick={() =>
                                  ejecutarTx(`Confirmar #${d.id}`, () =>
                                    getContract(true).confirmReceipt(d.id),
                                  )
                                }
                              >
                                Confirmar recepcion
                              </button>
                            )}
                            {isSeller && (
                              <button
                                type="button"
                                className="btn btn-main"
                                disabled={!confirmCaducada}
                                onClick={() =>
                                  ejecutarTx(`Cobrar timeout #${d.id}`, () =>
                                    getContract(true).releaseAfterTimeout(d.id),
                                  )
                                }
                              >
                                Cobrar por plazo vencido
                              </button>
                            )}
                          </div>

                          {!confirmCaducada && (
                            <>
                              <label htmlFor={`disp-${d.id}`}>
                                Prueba para abrir disputa (IPFS)
                              </label>
                              <input
                                id={`disp-${d.id}`}
                                type="file"
                                onChange={(e) =>
                                  setDisputeFiles({
                                    ...disputeFiles,
                                    [d.id]: e.target.files[0] || null,
                                  })
                                }
                              />
                              <button
                                type="button"
                                className="btn btn-danger"
                                onClick={() => handleOpenDispute(d.id)}
                              >
                                Abrir disputa
                              </button>
                            </>
                          )}
                        </div>
                      )}

                      {/* acciones del arbitro cuando esta En disputa (5) */}
                      {d.state === 5 && esArbitro && (
                        <div className="inline-box">
                          <div className="row">
                            <button
                              type="button"
                              className="btn btn-main"
                              onClick={() =>
                                ejecutarTx(`Resolver #${d.id} (vendedor)`, () =>
                                  getContract(true).resolveDispute(d.id, true),
                                )
                              }
                            >
                              Dar razon al vendedor
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger"
                              onClick={() =>
                                ejecutarTx(
                                  `Resolver #${d.id} (comprador)`,
                                  () =>
                                    getContract(true).resolveDispute(
                                      d.id,
                                      false,
                                    ),
                                )
                              }
                            >
                              Dar razon al comprador
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

export default App;
