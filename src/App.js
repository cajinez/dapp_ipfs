import React, { useEffect, useState } from "react";
import "./App.css";
import { create } from "kubo-rpc-client";
import { ethers } from "ethers";
import { Buffer } from "buffer";
import logo from "./ethereumLogo.png";
import { addresses, abis } from "./contracts";

const defaultProvider = new ethers.providers.Web3Provider(window.ethereum);
const ipfsContract = new ethers.Contract(
  addresses.ipfs,
  abis.ipfs,
  defaultProvider
);

async function readCurrentUserFile() {
  const signerAddress = await defaultProvider.getSigner().getAddress();
  const result = await ipfsContract.getUserCid(signerAddress);
  console.log({ result });
  return result;
}

function App() {
  const [ipfsHash, setIpfsHash] = useState("");
  const [file, setFile] = useState(null);
  const [priceEth, setPriceEth] = useState("0.001");

  useEffect(() => {
    window.ethereum.enable();
  }, []);

  useEffect(() => {
    async function readFile() {
      try {
        const cid = await readCurrentUserFile();
        if (cid && cid !== "") setIpfsHash(cid);
      } catch (err) {
        console.log(err.message);
      }
    }
    readFile();
  }, []);

  async function setDealIPFS(hash, priceInEth) {
    const ipfsWithSigner = ipfsContract.connect(defaultProvider.getSigner());
    console.log("TX contract EscrowIpfs");
    const priceWei = ethers.utils.parseEther(priceInEth || "0");
    const tx = await ipfsWithSigner.setDealIPFS(hash, priceWei);
    console.log({ tx });
    setIpfsHash(hash);
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const client = await create("/ip4/127.0.0.1/tcp/5001");
      const result = await client.add(file);
      await client.files.cp(`/ipfs/${result.cid}`, `/${result.cid}`);
      console.log("CID subido a IPFS:", result.cid.toString());

      await setDealIPFS(result.cid.toString(), priceEth);
    } catch (error) {
      console.log(error.message);
    }
  };

  const retrieveFile = (e) => {
    const data = e.target.files[0];
    const reader = new window.FileReader();
    reader.readAsArrayBuffer(data);
    reader.onloadend = () => {
      setFile(Buffer(reader.result));
    };
    e.preventDefault();
  };

  return (
    <div className="App">
      <header className="App-header">
        <img src={logo} className="App-logo" alt="logo" />
        <h2>EscrowMarket IPFS - Registro de Evidencias</h2>
        <p>
          Sube la ficha del producto o albarán de envío a IPFS y registra el
          trato en Sepolia.
        </p>
        <form className="form" onSubmit={handleSubmit}>
          <div style={{ marginBottom: "15px" }}>
            <label>Precio del trato (ETH): </label>
            <input
              type="text"
              value={priceEth}
              onChange={(e) => setPriceEth(e.target.value)}
              style={{ padding: "5px", width: "100px" }}
            />
          </div>
          <input type="file" name="data" onChange={retrieveFile} />
          <button type="submit" className="btn">
            Registrar Trato y Subir a IPFS
          </button>
        </form>

        {ipfsHash && (
          <div style={{ marginTop: "25px", fontSize: "16px" }}>
            <p>
              <strong>CID de Evidencia guardado en Contrato:</strong> {ipfsHash}
            </p>
            <a
              href={`http://127.0.0.1:8080/ipfs/${ipfsHash}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#61dafb" }}
            >
              Abrir documento/imagen desde el nodo IPFS
            </a>
          </div>
        )}
      </header>
    </div>
  );
}

export default App;