// SPDX-License-Identifier: MIT
pragma solidity ^0.8.3;

contract EscrowIpfs {
    struct DealItem {
        address seller;
        address buyer;
        string ipfsCid;      // Hash CID del documento/foto del producto en IPFS
        uint256 price;       // Precio o depósito en garantía (wei)
        bool isConfirmed;    // Estado de confirmación de entrega/evidencia
    }

    // Guardamos el último trato/evidencia subido por cada usuario
    mapping(address => DealItem) public userDeals;

    event EvidenceUploaded(address indexed user, string ipfsCid, uint256 price);
    event DealConfirmed(address indexed buyer, address indexed seller, uint256 amount);

    // 1. Subir el CID del producto/evidencia a IPFS y registrar el precio
    function setDealIPFS(string memory _cid, uint256 _price) external payable {
        userDeals[msg.sender] = DealItem({
            seller: msg.sender,
            buyer: address(0),
            ipfsCid: _cid,
            price: _price,
            isConfirmed: false
        });
        emit EvidenceUploaded(msg.sender, _cid, _price);
    }

    // 2. Función simple de lectura para el frontend (compatible con la estructura del Ej 1)
    function getUserCid(address _user) external view returns (string memory) {
        return userDeals[_user].ipfsCid;
    }

    // 3. Confirmar recepción / liberar garantía
    function confirmEvidence(address _seller) external payable {
        DealItem storage deal = userDeals[_seller];
        require(bytes(deal.ipfsCid).length > 0, "No hay evidencia en IPFS");
        require(!deal.isConfirmed, "El trato ya fue confirmado");
        require(msg.value >= deal.price, "Ether insuficiente para el deposito");

        deal.buyer = msg.sender;
        deal.isConfirmed = true;

        (bool ok, ) = payable(deal.seller).call{value: msg.value}("");
        require(ok, "Fallo al transferir Ether");

        emit DealConfirmed(msg.sender, _seller, msg.value);
    }
}