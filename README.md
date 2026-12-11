# Trabajo Tutelado: EscrowMarket IPFS

**Asignatura:** Tecnologías de Registro Distribuido y Blockchain (BC) - MUniCS (Universidade da Coruña)  
**Autores:** Pablo Blanco Pumar e Iván Martínez Fernández  
**Fecha:** Diciembre de 2026

## Descripción del proyecto

**EscrowMarket IPFS** es una DApp de compraventa entre particulares con depósito en garantía (_escrow_) desplegada en la red de pruebas **Ethereum Sepolia** e integrada con un nodo local de **IPFS**.

El comprador deposita el importe en ETH en el contrato inteligente junto con el acuerdo de compra almacenado en IPFS. Los fondos permanecen custodiados automáticamente hasta que el comprador confirma la recepción, vence el plazo de confirmación o un árbitro neutral resuelve una disputa revisando las evidencias inmutables en IPFS (0 % de comisión en tratos normales; 1 % fijo únicamente en disputas).

## Componentes principales

- **Smart Contract (`EscrowMarketIPFS.sol`):** Programado en Solidity `^0.8.20` y desplegado en Sepolia (Chain ID `11155111`). Implementa máquina de estados (`Funded`, `Shipped`, `Completed`, `Refunded`, `Disputed`, `Resolved`), plazos automáticos, control de acceso por modificadores, almacenamiento de CIDs de IPFS (`descriptionCid`, `shippingCid`, `disputeCid`) y patrón _pull-payment_ (`credits` + `withdraw()`).
- **Almacenamiento _off-chain_ (IPFS / Kubo en Docker):** Nodo local que recibe las evidencias vía API RPC (`127.0.0.1:5001`) y las sirve mediante el gateway HTTP (`127.0.0.1:8080/ipfs/<CID>`).
- **Front-end (`dapp_ipfs/`):** Aplicación web en React con `ethers.js` v5.7.0, `kubo-rpc-client` y MetaMask. Adapta los botones y pestañas según el rol conectado (**Comprador**, **Vendedor** o **Árbitro**). La dirección desplegada y el ABI se configuran en `dapp_ipfs/src/contracts/`.

## Requisitos previos

- **Docker** (para levantar el nodo local de IPFS).
- **Node.js** (v18 o superior) y `npm`.
- **MetaMask** configurado en la red de pruebas **Sepolia** con tres cuentas de prueba con saldo SepoliaETH (Comprador, Vendedor y Árbitro).

## Ejecución rápida

1. **Iniciar el nodo IPFS en Docker (PowerShell):**

   ```powershell
   docker run -d --name ipfs_host -v "${PWD}:/export" -v "${PWD}:/data/ipfs" -p 4001:4001 -p 4001:4001/udp -p 127.0.0.1:8080:8080 -p 127.0.0.1:5001:5001 ipfs/kubo
   ```

   _(Si el contenedor ya fue creado previamente, basta con ejecutar `docker start ipfs_host`)._

2. **Habilitar CORS en el contenedor IPFS:**

   ```powershell
   docker exec ipfs_host ipfs config --json API.HTTPHeaders.Access-Control-Allow-Origin '["http://0.0.0.0:5001", "http://localhost:3000", "http://127.0.0.1:5001", "https://webui.ipfs.io"]'
   docker restart ipfs_host
   ```

   El panel web del nodo queda accesible en `http://127.0.0.1:5001/webui`.

3. **Instalar dependencias y lanzar la aplicación React:**

   ```bash
   cd dapp_ipfs
   npm install
   npm start
   ```

   La DApp se abrirá automáticamente en `http://localhost:3000`.
