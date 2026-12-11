// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title EscrowMarketIPFS — Compraventa con deposito en garantia, arbitro y evidencias en IPFS
contract EscrowMarketIPFS {
    enum State { None, Funded, Shipped, Completed, Refunded, Disputed, Resolved }

    struct Deal {
        address buyer;
        uint96  amount;
        address seller;
        State   state;
        uint40  deadline;       // limite para que el vendedor marque el envio
        uint40  shippedAt;      // instante en que se marco el envio
        string  descriptionCid; // CID de IPFS con la ficha/foto del producto
        string  shippingCid;    // CID de IPFS con justificante de envio (opcional)
        string  disputeCid;     // CID de IPFS con pruebas para el arbitro
    }

    uint256 public constant ARBITER_FEE_BPS = 100; // 1% de comision solo en disputas
    uint256 private constant BPS = 10000;

    address public immutable arbiter;
    uint40  public immutable confirmWindow; // segundos tras el envio para confirmar o disputar

    uint256 public nextDealId;
    mapping(uint256 => Deal) public deals;
    mapping(address => uint256) public credits; // saldo retirable (patron pull-payment)

    event DealCreated(
        uint256 indexed id,
        address indexed buyer,
        address indexed seller,
        uint256 amount,
        uint40 deadline,
        string descriptionCid
    );
    event DealStateChanged(uint256 indexed id, State state);
    event DisputeOpened(uint256 indexed id, address indexed openedBy, string disputeCid);
    event DisputeResolved(uint256 indexed id, bool releasedToSeller, uint256 arbiterFee);
    event Withdrawal(address indexed account, uint256 amount);

    modifier inState(uint256 id, State _state) {
        require(deals[id].state == _state, "Estado incorrecto para esta accion");
        _;
    }

    modifier onlyBuyer(uint256 id) {
        require(msg.sender == deals[id].buyer, "Solo el comprador puede ejecutar esto");
        _;
    }

    modifier onlySeller(uint256 id) {
        require(msg.sender == deals[id].seller, "Solo el vendedor puede ejecutar esto");
        _;
    }

    modifier onlyArbiter() {
        require(msg.sender == arbiter, "Solo el arbitro puede ejecutar esto");
        _;
    }

    constructor(address _arbiter, uint40 _confirmWindow) {
        require(_arbiter != address(0), "El arbitro no puede ser la direccion cero");
        require(_confirmWindow > 0, "Ventana de confirmacion invalida");
        arbiter = _arbiter;
        confirmWindow = _confirmWindow;
    }

    function createDeal(
        address _seller,
        string calldata _descriptionCid,
        uint40 _shippingWindow
    ) external payable returns (uint256 id) {
        require(
            _seller != address(0) &&
            _seller != msg.sender &&
            _seller != arbiter &&
            msg.sender != arbiter,
            "Participantes invalidos"
        );
        require(msg.value > 0 && msg.value <= type(uint96).max, "Importe invalido");
        require(_shippingWindow > 0, "Plazo de envio invalido");
        require(bytes(_descriptionCid).length > 0, "Debes incluir el CID de IPFS");

        uint40 deadline = uint40(block.timestamp) + _shippingWindow;
        id = nextDealId;
        nextDealId = id + 1;

        deals[id] = Deal({
            buyer: msg.sender,
            amount: uint96(msg.value),
            seller: _seller,
            state: State.Funded,
            deadline: deadline,
            shippedAt: 0,
            descriptionCid: _descriptionCid,
            shippingCid: "",
            disputeCid: ""
        });

        emit DealCreated(id, msg.sender, _seller, msg.value, deadline, _descriptionCid);
    }

    function markShipped(uint256 id, string calldata _shippingCid)
        external
        onlySeller(id)
        inState(id, State.Funded)
    {
        require(block.timestamp <= deals[id].deadline, "El plazo de envio ha expirado");

        deals[id].state = State.Shipped;
        deals[id].shippedAt = uint40(block.timestamp);
        deals[id].shippingCid = _shippingCid;

        emit DealStateChanged(id, State.Shipped);
    }

    function confirmReceipt(uint256 id)
        external
        onlyBuyer(id)
        inState(id, State.Shipped)
    {
        deals[id].state = State.Completed;
        credits[deals[id].seller] += deals[id].amount;

        emit DealStateChanged(id, State.Completed);
    }

    function releaseAfterTimeout(uint256 id)
        external
        onlySeller(id)
        inState(id, State.Shipped)
    {
        require(
            block.timestamp > uint256(deals[id].shippedAt) + confirmWindow,
            "Plazo de confirmacion aun abierto"
        );

        deals[id].state = State.Completed;
        credits[deals[id].seller] += deals[id].amount;

        emit DealStateChanged(id, State.Completed);
    }

    function claimRefund(uint256 id)
        external
        onlyBuyer(id)
        inState(id, State.Funded)
    {
        require(block.timestamp > deals[id].deadline, "Aun hay tiempo para el envio");

        deals[id].state = State.Refunded;
        credits[deals[id].buyer] += deals[id].amount;

        emit DealStateChanged(id, State.Refunded);
    }

    function cancelDeal(uint256 id)
        external
        onlySeller(id)
        inState(id, State.Funded)
    {
        deals[id].state = State.Refunded;
        credits[deals[id].buyer] += deals[id].amount;

        emit DealStateChanged(id, State.Refunded);
    }

    function openDispute(uint256 id, string calldata _disputeCid)
        external
        inState(id, State.Shipped)
    {
        Deal storage d = deals[id];
        require(msg.sender == d.buyer || msg.sender == d.seller, "No eres participante");
        require(
            block.timestamp <= uint256(d.shippedAt) + confirmWindow,
            "Fuera de plazo para abrir disputa"
        );

        d.state = State.Disputed;
        d.disputeCid = _disputeCid;

        emit DealStateChanged(id, State.Disputed);
        emit DisputeOpened(id, msg.sender, _disputeCid);
    }

    function resolveDispute(uint256 id, bool releaseToSeller)
        external
        onlyArbiter
        inState(id, State.Disputed)
    {
        Deal storage d = deals[id];
        d.state = State.Resolved;

        uint256 fee = (uint256(d.amount) * ARBITER_FEE_BPS) / BPS;
        address winner = releaseToSeller ? d.seller : d.buyer;
        uint256 payout = uint256(d.amount) - fee;

        credits[winner] += payout;
        if (fee > 0) {
            credits[arbiter] += fee;
        }

        emit DealStateChanged(id, State.Resolved);
        emit DisputeResolved(id, releaseToSeller, fee);
    }

    function withdraw() external {
        uint256 amount = credits[msg.sender];
        require(amount > 0, "Nada que retirar");

        credits[msg.sender] = 0;

        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "Fallo al transferir Ether");

        emit Withdrawal(msg.sender, amount);
    }
}