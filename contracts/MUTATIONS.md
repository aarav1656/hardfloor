# Mutation checks

`scripts/mutate.sh` breaks one money guard at a time in a scratch copy, runs that contract's tests, then runs the untouched copy. It exits 1 if any mutation survives. Output of the run that produced this file:

```text
RED    M1 headers: proof of work
         test::forged_or_unlinked_mainnet_headers_are_refused
         test::timestamps_bits_and_work_are_enforced
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.63s
RED    M2 headers: nBits follows the retarget rule
         test::a_boundary_header_that_keeps_the_old_bits_is_refused
         test::timestamps_bits_and_work_are_enforced
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.51s
RED    M3 headers: each header links to the one before
         test::forged_or_unlinked_mainnet_headers_are_refused
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.27s
RED    M4 headers: median time past
         test::timestamps_bits_and_work_are_enforced
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.29s
RED    M5 headers: future time limit
         test::timestamps_bits_and_work_are_enforced
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.32s
RED    M6 headers: only more work moves the tip
         test::a_heavier_branch_replaces_blocks_and_equal_work_does_not
         test::any_order_of_branches_ends_on_the_heaviest_chain
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.06s
RED    M7 headers: reorg window
         test::a_branch_deeper_than_the_window_is_refused
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.73s
RED    M8 headers: confirmations
         test::a_real_mainnet_payment_is_proven
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.52s
RED    M9 headers: proof depth equals the coinbase depth (CVE-2017-12842)
         test::a_payment_hidden_under_a_64_byte_transaction_is_refused
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.30s
RED    M10 headers: 64-byte transactions
         test::a_payment_hidden_under_a_64_byte_transaction_is_refused
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.44s
RED    M11 headers: coinbase argument is a coinbase
         test::a_real_mainnet_payment_is_proven
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.70s
RED    M12 headers: both branches reach the Merkle root
         test::a_real_mainnet_payment_is_proven
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.44s
RED    M13 puts: a large payment transaction is provable
         test::a_payment_inside_a_large_batch_counts_within_the_memory_limit
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 38.09s
RED    M14 puts: outputs are returned within the memory limit
         test::a_payment_inside_a_large_batch_counts_within_the_memory_limit
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 39.22s
RED    M15 headers: retarget clamp
         test::next_bits_matches_every_sampled_mainnet_retarget
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.29s
RED    M16 puts: one put per script
         test::random_operation_sequences_hold_the_invariants
         test::write_refuses_bad_terms_and_reused_scripts
         test result: FAILED. 13 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.15s
RED    M17 puts: stale tip
         test::buy_refuses_stale_near_expiry_far_expiry_and_over_cap
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 13 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.40s
RED    M18 puts: enough blocks left at purchase
         test::buy_refuses_stale_near_expiry_far_expiry_and_over_cap
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 13 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.30s
RED    M19 puts: tenor inside header retention
         test::buy_refuses_stale_near_expiry_far_expiry_and_over_cap
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 38.34s
RED    M20 puts: open strikes past the cap need more confirmations
         test::buy_refuses_stale_near_expiry_far_expiry_and_over_cap
         test::open_strikes_past_the_cap_need_more_confirmations_up_to_a_limit
         test result: FAILED. 13 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 36.85s
RED    M21 puts: confirmation ceiling
         test::open_strikes_past_the_cap_need_more_confirmations_up_to_a_limit
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 40.00s
RED    M22 puts: exercise needs the confirmations of the put
         test::open_strikes_past_the_cap_need_more_confirmations_up_to_a_limit
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 40.43s
RED    M23 puts: script keyed by writer
         test::a_copied_script_neither_blocks_the_writer_nor_takes_the_holders_payment
         test::an_outpoint_counts_once_even_if_two_puts_shared_a_script
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 12 passed; 3 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.10s
RED    M24 puts: outpoint keyed by writer
         test::a_copied_script_neither_blocks_the_writer_nor_takes_the_holders_payment
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 36.67s
RED    M25 puts: a block that joined the chain after the purchase counts
         test::a_block_that_replaced_the_tip_after_the_purchase_counts
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 53.00s
RED    M26 puts: payment after purchase
         test::a_block_that_was_replaced_before_the_purchase_does_not_count
         test::only_a_payment_of_the_right_size_time_and_script_counts
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 12 passed; 3 failed; 0 ignored; 0 measured; 0 filtered out; finished in 29.62s
RED    M27 puts: payment by expiry
         test::only_a_payment_of_the_right_size_time_and_script_counts
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 13 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 18.72s
RED    M28 puts: payment covers the sats
         test::only_a_payment_of_the_right_size_time_and_script_counts
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 13 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 10.14s
RED    M29 puts: payment goes to the put script
         test::only_a_payment_of_the_right_size_time_and_script_counts
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 47.90s
RED    M30 puts: outpoint counts once
         test::an_outpoint_counts_once_even_if_two_puts_shared_a_script
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 48.26s
RED    M31 puts: a put pays once
         test::a_proof_inside_the_challenge_still_wins
         test::a_proven_payment_pays_the_holder_once
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 12 passed; 3 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.26s
RED    M32 puts: strike goes to the holder
         test::a_copied_script_neither_blocks_the_writer_nor_takes_the_holders_payment
         test::a_proven_payment_pays_the_holder_once
         test::a_recipient_that_cannot_take_cash_gets_a_credit
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 11 passed; 4 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.27s
RED    M33 puts: no reclaim before expiry
         test::open_strikes_past_the_cap_need_more_confirmations_up_to_a_limit
         test::random_operation_sequences_hold_the_invariants
         test::the_writer_reclaims_only_after_expiry_and_the_challenge
         test result: FAILED. 12 passed; 3 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.25s
RED    M34 puts: reclaim waits for the confirmations of the put
         test::open_strikes_past_the_cap_need_more_confirmations_up_to_a_limit
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 53.85s
RED    M35 puts: reclaim waits out the challenge
         test::random_operation_sequences_hold_the_invariants
         test::the_writer_reclaims_only_after_expiry_and_the_challenge
         test result: FAILED. 13 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 11.87s
RED    M36 puts: reclaim needs a started challenge
         test::random_operation_sequences_hold_the_invariants
         test::the_writer_reclaims_only_after_expiry_and_the_challenge
         test result: FAILED. 13 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.07s
RED    M37 puts: writer signs write
         test::a_block_that_replaced_the_tip_after_the_purchase_counts
         test::a_block_that_was_replaced_before_the_purchase_does_not_count
         test::a_copied_script_neither_blocks_the_writer_nor_takes_the_holders_payment
         test::a_payment_inside_a_large_batch_counts_within_the_memory_limit
         test result: FAILED. 0 passed; 15 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.02s
RED    M38 puts: writer signs cancel
         test::signatures_are_required_where_money_leaves_someone
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 56.33s
RED    M39 puts: holder signs buy
         test::a_block_that_replaced_the_tip_after_the_purchase_counts
         test::a_block_that_was_replaced_before_the_purchase_does_not_count
         test::a_copied_script_neither_blocks_the_writer_nor_takes_the_holders_payment
         test::a_payment_inside_a_large_batch_counts_within_the_memory_limit
         test result: FAILED. 2 passed; 13 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.18s
RED    M40 puts: cancel only while unsold
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.66s
RED    M41 puts: failed payout becomes a credit
         test::a_recipient_that_cannot_take_cash_gets_a_credit
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 13 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 4.49s
RED    M42 puts: a credit is paid once
         test::a_recipient_that_cannot_take_cash_gets_a_credit
         test result: FAILED. 14 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 53.60s
GREEN  all guards restored
         test result: ok. 14 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.74s
         test result: ok. 15 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 46.67s
```

M37 and M39 go red through the token: without the contract's own `require_auth`, the cash transfer asks for a signature the call no longer declares.
