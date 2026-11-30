// SPDX-License-Identifier: GPL-2.0-or-later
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

import {LibBit} from "solady/utils/LibBit.sol";

/// @title TickMath
/// @notice Port of Uniswap v3-core TickMath (GPL-2.0-or-later) to Solidity 0.8.
///         sqrtPriceX96 = sqrt(1.0001^tick) * 2^96, for ticks in [MIN_TICK, MAX_TICK].
library TickMath {
    error TickOutOfRange();
    error PriceOutOfRange();

    int24 internal constant MIN_TICK = -887272;
    int24 internal constant MAX_TICK = 887272;
    uint160 internal constant MIN_SQRT_RATIO = 4295128739;
    uint160 internal constant MAX_SQRT_RATIO = 1461446703485210103287273052203988822378723970342;

    function getSqrtRatioAtTick(int24 tick) internal pure returns (uint160 sqrtPriceX96) {
        unchecked {
            uint256 absTick = tick < 0 ? uint256(-int256(tick)) : uint256(int256(tick));
            if (absTick > uint256(int256(MAX_TICK))) revert TickOutOfRange();

            uint256 ratio =
                absTick & 0x1 != 0 ? 0xfffcb933bd6fad37aa2d162d1a594001 : 0x100000000000000000000000000000000;
            if (absTick & 0x2 != 0) ratio = (ratio * 0xfff97272373d413259a46990580e213a) >> 128;
            if (absTick & 0x4 != 0) ratio = (ratio * 0xfff2e50f5f656932ef12357cf3c7fdcc) >> 128;
            if (absTick & 0x8 != 0) ratio = (ratio * 0xffe5caca7e10e4e61c3624eaa0941cd0) >> 128;
            if (absTick & 0x10 != 0) ratio = (ratio * 0xffcb9843d60f6159c9db58835c926644) >> 128;
            if (absTick & 0x20 != 0) ratio = (ratio * 0xff973b41fa98c081472e6896dfb254c0) >> 128;
            if (absTick & 0x40 != 0) ratio = (ratio * 0xff2ea16466c96a3843ec78b326b52861) >> 128;
            if (absTick & 0x80 != 0) ratio = (ratio * 0xfe5dee046a99a2a811c461f1969c3053) >> 128;
            if (absTick & 0x100 != 0) ratio = (ratio * 0xfcbe86c7900a88aedcffc83b479aa3a4) >> 128;
            if (absTick & 0x200 != 0) ratio = (ratio * 0xf987a7253ac413176f2b074cf7815e54) >> 128;
            if (absTick & 0x400 != 0) ratio = (ratio * 0xf3392b0822b70005940c7a398e4b70f3) >> 128;
            if (absTick & 0x800 != 0) ratio = (ratio * 0xe7159475a2c29b7443b29c7fa6e889d9) >> 128;
            if (absTick & 0x1000 != 0) ratio = (ratio * 0xd097f3bdfd2022b8845ad8f792aa5825) >> 128;
            if (absTick & 0x2000 != 0) ratio = (ratio * 0xa9f746462d870fdf8a65dc1f90e061e5) >> 128;
            if (absTick & 0x4000 != 0) ratio = (ratio * 0x70d869a156d2a1b890bb3df62baf32f7) >> 128;
            if (absTick & 0x8000 != 0) ratio = (ratio * 0x31be135f97d08fd981231505542fcfa6) >> 128;
            if (absTick & 0x10000 != 0) ratio = (ratio * 0x9aa508b5b7a84e1c677de54f3e99bc9) >> 128;
            if (absTick & 0x20000 != 0) ratio = (ratio * 0x5d6af8dedb81196699c329225ee604) >> 128;
            if (absTick & 0x40000 != 0) ratio = (ratio * 0x2216e584f5fa1ea926041bedfe98) >> 128;
            if (absTick & 0x80000 != 0) ratio = (ratio * 0x48a170391f7dc42444e8fa2) >> 128;

            if (tick > 0) ratio = type(uint256).max / ratio;

            // Q128.128 -> Q64.96, rounding up so getTickAtSqrtRatio of the result is consistent.
            sqrtPriceX96 = uint160((ratio >> 32) + (ratio % (1 << 32) == 0 ? 0 : 1));
        }
    }

    /// @return tick The greatest tick whose sqrt ratio is <= sqrtPriceX96.
    function getTickAtSqrtRatio(uint160 sqrtPriceX96) internal pure returns (int24 tick) {
        if (sqrtPriceX96 < MIN_SQRT_RATIO || sqrtPriceX96 >= MAX_SQRT_RATIO) revert PriceOutOfRange();
        unchecked {
            uint256 ratio = uint256(sqrtPriceX96) << 32;
            uint256 msb = LibBit.fls(ratio); // ratio > 0, so this is the most significant bit index
            uint256 r = msb >= 128 ? ratio >> (msb - 127) : ratio << (127 - msb);

            int256 log_2 = (int256(msb) - 128) << 64;
            assembly ("memory-safe") {
                for { let i := 63 } gt(i, 49) { i := sub(i, 1) } {
                    r := shr(127, mul(r, r))
                    let f := shr(128, r)
                    log_2 := or(log_2, shl(i, f))
                    r := shr(f, r)
                }
            }

            int256 log_sqrt10001 = log_2 * 255738958999603826347141; // 128.128 number

            int24 tickLow = int24((log_sqrt10001 - 3402992956809132418596140100660247210) >> 128);
            int24 tickHi = int24((log_sqrt10001 + 291339464771989622907027621153398088495) >> 128);

            tick = tickLow == tickHi ? tickLow : getSqrtRatioAtTick(tickHi) <= sqrtPriceX96 ? tickHi : tickLow;
        }
    }
}
