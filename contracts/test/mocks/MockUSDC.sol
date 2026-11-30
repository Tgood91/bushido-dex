// SPDX-License-Identifier: MIT
/*
  ==============================================================================
                     ____  _   _ ____  _   _ ___ ____   ___
                    | __ )| | | / ___|| | | |_ _|  _ \ / _ \
                    |  _ \| | | \___ \| |_| || || | | | | | |
                    | |_) | |_| |___) |  _  || || |_| | |_| |
                    |____/ \___/|____/|_| |_|___|____/ \___/

                          ____________________________
                        _|____________________________|_
                           ||   __            __   ||
                           ||  ( o)__________(o )  ||
                           ||   \   ________   /   ||
                           ||    \ |  ____  | /    ||
                           ||   __\|________|/__   ||
                           ||  /  /  [義勇仁] \  \  ||
                           || /__/____________\__\ ||
                         __||______________________||__

          TOBYWORLD · TOADGANG · BUSHIDO BASE DEPLOYMENT RITUAL
          ------------------------------------------------------
          "Study the lore. Verify the system. Discipline over DeFi."
          Charter Mandate     : Default to ABSTAIN without explicit mandate
          Evidence Discipline : Verified On-Chain Fact != Mutable Snapshot
          Network Notice      : Base deployment implies NO Coinbase endorsement
          Canonical Lore Ref  : habit-forming-tobyworld-ai.habitforming.chatgpt.site
  ==============================================================================
*/
pragma solidity ^0.8.24;

/// @dev USDC-like token with EIP-3009 transferWithAuthorization, which is what x402
///      facilitators call to settle an "exact" scheme payment on Base.
contract MockUSDC {
    string public constant name = "Bushido Test USDC";
    string public constant version = "2";
    string public constant symbol = "tUSDC";
    uint8 public constant decimals = 6;

    bytes32 public constant TRANSFER_WITH_AUTHORIZATION_TYPEHASH = keccak256(
        "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );
    bytes32 public immutable DOMAIN_SEPARATOR;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => mapping(bytes32 => bool)) public authorizationState;

    constructor() {
        DOMAIN_SEPARATOR = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes(name)),
                keccak256(bytes(version)),
                block.chainid,
                address(this)
            )
        );
    }

    function mint(address to, uint256 amt) external {
        balanceOf[to] += amt;
    }

    function approve(address s, uint256 amt) external returns (bool) {
        allowance[msg.sender][s] = amt;
        return true;
    }

    function transfer(address to, uint256 amt) external returns (bool) {
        balanceOf[msg.sender] -= amt;
        balanceOf[to] += amt;
        return true;
    }

    function transferFrom(address f, address to, uint256 amt) external returns (bool) {
        allowance[f][msg.sender] -= amt;
        balanceOf[f] -= amt;
        balanceOf[to] += amt;
        return true;
    }

    function authorizationDigest(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce
    ) public view returns (bytes32) {
        bytes32 structHash =
            keccak256(abi.encode(TRANSFER_WITH_AUTHORIZATION_TYPEHASH, from, to, value, validAfter, validBefore, nonce));
        return keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
    }

    function transferWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        require(block.timestamp > validAfter, "auth not yet valid");
        require(block.timestamp < validBefore, "auth expired");
        require(!authorizationState[from][nonce], "auth used");
        address signer = ecrecover(authorizationDigest(from, to, value, validAfter, validBefore, nonce), v, r, s);
        require(signer != address(0) && signer == from, "invalid signature");
        authorizationState[from][nonce] = true;
        balanceOf[from] -= value;
        balanceOf[to] += value;
    }
}
