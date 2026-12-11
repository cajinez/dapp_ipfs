# Práctica 2: Almacenamiento y distribución con IPFS (EscrowMarket IPFS)

**Asignatura:** Tecnologías de Registro Distribuido y Blockchain (BC) - MUniCS (UDC)  
**Autores:** Pablo Blanco Pumar e Iván Martínez Fernández

## Contenido de la práctica

- **Ejercicio 1 (`IpfsStorage.sol`):** Despliegue del contrato base en la red de pruebas Sepolia y configuración de un nodo local de IPFS en Docker (`ipfs/kubo`) conectado a una DApp en React para subir archivos y guardar su hash (CID) en la blockchain.
- **Ejercicio 2 (`EscrowIpfs.sol`):** Adaptación a nuestro caso de uso de compraventa con depósito en garantía (_EscrowMarket_). Permite subir pruebas documentales o fotos del producto a IPFS (evitando el alto coste de gas de guardar archivos en Ethereum) y registrar en el contrato inteligente el CID junto con el precio del trato en ETH.

## Ejecución rápida

1. **Iniciar nodo IPFS en Docker (PowerShell):**

   ```powershell
   docker run -d --name ipfs_host -v "${PWD}:/export" -v "${PWD}:/data/ipfs" -p 4001:4001 -p 4001:4001/udp -p 127.0.0.1:8080:8080 -p 127.0.0.1:5001:5001 ipfs/kubo
   ```

2. **Habilitar CORS en el contenedor IPFS:**

   ```powershell
   docker exec ipfs_host ipfs config --json API.HTTPHeaders.Access-Control-Allow-Origin '["http://0.0.0.0:5001", "http://localhost:3000", "http://127.0.0.1:5001", "https://webui.ipfs.io"]'
   docker restart ipfs_host
   ```

3. **Lanzar la aplicación React:**

   ```bash
   cd dapp_ipfs
   npm install
   npm start
   ```
