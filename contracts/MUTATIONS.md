# Mutation checks

`ops/mutate.sh` breaks one money guard at a time in a scratch copy, runs that contract's tests, then runs the untouched copy. It exits 1 if any mutation survives. Output of the run that produced this file:

```text
RED    M1 headers: proof of work
         test::forged_or_unlinked_mainnet_headers_are_refused
         test::timestamps_bits_and_work_are_enforced
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.30s
RED    M2 headers: nBits follows the retarget rule
         test::a_boundary_header_that_keeps_the_old_bits_is_refused
         test::timestamps_bits_and_work_are_enforced
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.34s
RED    M3 headers: each header links to the one before
         test::forged_or_unlinked_mainnet_headers_are_refused
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.32s
RED    M4 headers: median time past
         test::timestamps_bits_and_work_are_enforced
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.31s
RED    M5 headers: future time limit
         test::timestamps_bits_and_work_are_enforced
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.34s
RED    M6 headers: only more work moves the tip
         test::a_heavier_branch_replaces_blocks_and_equal_work_does_not
         test::any_order_of_branches_ends_on_the_heaviest_chain
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.08s
RED    M7 headers: reorg window
         test::a_branch_deeper_than_the_window_is_refused
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.34s
RED    M8 headers: confirmations
         test::a_real_mainnet_payment_is_proven
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.31s
RED    M9 headers: proof depth equals the coinbase depth (CVE-2017-12842)
         test::a_payment_hidden_under_a_64_byte_transaction_is_refused
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.31s
RED    M10 headers: 64-byte transactions
         test::a_payment_hidden_under_a_64_byte_transaction_is_refused
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.31s
RED    M11 headers: coinbase argument is a coinbase
         test::a_real_mainnet_payment_is_proven
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.30s
RED    M12 headers: both branches reach the Merkle root
         test::a_real_mainnet_payment_is_proven
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.29s
RED    M13 puts: a large payment transaction is provable
         test::a_payment_inside_a_large_batch_counts_within_the_memory_limit
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 36.37s
RED    M14 puts: outputs are returned within the memory limit
         test::a_payment_inside_a_large_batch_counts_within_the_memory_limit
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 37.38s
RED    M15 headers: retarget clamp
         test::next_bits_matches_every_sampled_mainnet_retarget
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.30s
RED    M16 puts: one put per script
         test::random_operation_sequences_hold_the_invariants
         test::write_refuses_bad_terms_and_reused_scripts
         test result: FAILED. 14 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.16s
RED    M17 puts: stale tip
         test::buy_refuses_stale_near_expiry_far_expiry_and_over_cap
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 14 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.39s
RED    M18 puts: enough blocks left at purchase
         test::buy_refuses_stale_near_expiry_far_expiry_and_over_cap
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 14 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.28s
RED    M19 puts: tenor inside header retention
         test::buy_refuses_stale_near_expiry_far_expiry_and_over_cap
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 36.94s
RED    M20 puts: open strikes past the cap need more confirmations
         test::buy_refuses_stale_near_expiry_far_expiry_and_over_cap
         test::open_strikes_past_the_cap_need_more_confirmations_up_to_a_limit
         test result: FAILED. 14 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 36.43s
RED    M21 puts: confirmation ceiling
         test::open_strikes_past_the_cap_need_more_confirmations_up_to_a_limit
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 36.64s
RED    M22 puts: exercise needs the confirmations of the put
         test::open_strikes_past_the_cap_need_more_confirmations_up_to_a_limit
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 36.78s
RED    M23 puts: script keyed by writer
         test::a_copied_script_neither_blocks_the_writer_nor_takes_the_holders_payment
         test::an_outpoint_counts_once_even_if_two_puts_shared_a_script
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 13 passed; 3 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.09s
RED    M24 puts: outpoint keyed by writer
         test::a_copied_script_neither_blocks_the_writer_nor_takes_the_holders_payment
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 36.65s
RED    M25 puts: a block that joined the chain after the purchase counts
         test::a_block_that_replaced_the_tip_after_the_purchase_counts
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 37.13s
RED    M26 puts: payment after purchase
         test::a_block_that_was_replaced_before_the_purchase_does_not_count
         test::only_a_payment_of_the_right_size_time_and_script_counts
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 13 passed; 3 failed; 0 ignored; 0 measured; 0 filtered out; finished in 23.97s
RED    M27 puts: payment by expiry
         test::only_a_payment_of_the_right_size_time_and_script_counts
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 14 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 14.05s
RED    M28 puts: payment covers the sats
         test::only_a_payment_of_the_right_size_time_and_script_counts
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 14 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 6.95s
RED    M29 puts: payment goes to the put script
         test::only_a_payment_of_the_right_size_time_and_script_counts
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 37.20s
RED    M30 puts: outpoint counts once
         test::an_outpoint_counts_once_even_if_two_puts_shared_a_script
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 36.36s
RED    M31 puts: a put pays once
         test::a_proof_inside_the_challenge_still_wins
         test::a_proven_payment_pays_the_holder_once
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 13 passed; 3 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.14s
RED    M32 puts: strike goes to the holder
         test::a_copied_script_neither_blocks_the_writer_nor_takes_the_holders_payment
         test::a_proven_payment_pays_the_holder_once
         test::a_recipient_that_cannot_take_cash_gets_a_credit
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 12 passed; 4 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.15s
RED    M33 puts: no reclaim before expiry
         test::open_strikes_past_the_cap_need_more_confirmations_up_to_a_limit
         test::random_operation_sequences_hold_the_invariants
         test::the_writer_reclaims_only_after_expiry_and_the_challenge
         test result: FAILED. 13 passed; 3 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.13s
RED    M34 puts: reclaim waits for the confirmations of the put
         test::open_strikes_past_the_cap_need_more_confirmations_up_to_a_limit
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 39.26s
RED    M35 puts: reclaim waits out the challenge
         test::random_operation_sequences_hold_the_invariants
         test::the_writer_reclaims_only_after_expiry_and_the_challenge
         test result: FAILED. 14 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 7.73s
RED    M36 puts: reclaim needs a started challenge
         test::random_operation_sequences_hold_the_invariants
         test::the_writer_reclaims_only_after_expiry_and_the_challenge
         test result: FAILED. 14 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.32s
RED    M37 puts: writer signs write
         test::a_block_that_replaced_the_tip_after_the_purchase_counts
         test::a_block_that_was_replaced_before_the_purchase_does_not_count
         test::a_copied_script_neither_blocks_the_writer_nor_takes_the_holders_payment
         test::a_payment_inside_a_large_batch_counts_within_the_memory_limit
         test result: FAILED. 0 passed; 16 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.03s
RED    M38 puts: writer signs cancel
         test::signatures_are_required_where_money_leaves_someone
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 37.15s
RED    M39 puts: holder signs buy
         test::a_block_that_replaced_the_tip_after_the_purchase_counts
         test::a_block_that_was_replaced_before_the_purchase_does_not_count
         test::a_copied_script_neither_blocks_the_writer_nor_takes_the_holders_payment
         test::a_payment_inside_a_large_batch_counts_within_the_memory_limit
         test result: FAILED. 2 passed; 14 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.12s
RED    M40 puts: cancel only while unsold
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.21s
RED    M41 puts: failed payout becomes a credit
         test::a_recipient_that_cannot_take_cash_gets_a_credit
         test::random_operation_sequences_hold_the_invariants
         test result: FAILED. 14 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.70s
RED    M42 puts: no question to any other contract function
         test::a_put_calls_nothing_but_the_headers_and_the_cash
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 36.40s
RED    M43 puts: a credit is paid once
         test::a_recipient_that_cannot_take_cash_gets_a_credit
         test result: FAILED. 15 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 36.46s
RED    M44 writer: the owner's signature is checked
         test::revoke_and_a_new_owner_end_the_mandate
         test::the_owner_signs_anything_and_only_with_its_own_key_and_purpose
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.26s
RED    M45 writer: one purpose per signature
         test::revoke_and_a_new_owner_end_the_mandate
         test::the_owner_signs_anything_and_only_with_its_own_key_and_purpose
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.60s
RED    M46 writer: a new owner key is proved
         test::an_account_cannot_be_made_with_a_key_nobody_holds
         test::revoke_and_a_new_owner_end_the_mandate
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.21s
RED    M47 writer: exactly the named delegate
         test::only_the_named_delegate_and_only_if_it_agrees
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.39s
RED    M48 writer: the delegate signs
         test::a_delegate_signs_only_for_this_account
         test::only_the_named_delegate_and_only_if_it_agrees
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.28s
RED    M49 writer: a cancel only on the account's puts contract
         test::a_delegate_signs_nothing_but_the_three_calls
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.45s
RED    M50 writer: nothing but offer, cancel and withdraw
         test::a_delegate_signs_nothing_but_the_three_calls
         test::a_delegate_signs_only_for_this_account
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.49s
RED    M51 writer: one call and nothing under it
         test::a_delegate_signs_nothing_but_the_three_calls
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.35s
RED    M52 writer: an offer of this account
         test::a_delegate_signs_only_for_this_account
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.39s
RED    M53 writer: a ladder is not empty
         test::a_delegate_signs_nothing_but_the_three_calls
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.35s
RED    M54 writer: every put of a ladder is checked
         test::a_ladder_is_one_signature_and_each_put_needs_its_own_payment
         test::a_ladder_is_written_whole_or_not_at_all
         test::random_offers_never_leave_the_mandate
         test result: FAILED. 11 passed; 3 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.50s
RED    M55 writer: somebody signs an offer
         test::a_delegate_brings_cash_home_even_after_the_mandate_ends
         test::a_delegate_offers_and_the_money_comes_home_or_buys_bitcoin
         test::a_delegate_signs_nothing_but_the_three_calls
         test::a_delegate_signs_only_for_this_account
         test result: FAILED. 3 passed; 11 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.31s
RED    M56 writer: a withdrawal is for this account
         test::a_delegate_signs_only_for_this_account
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.40s
RED    M57 writer: no offer after the mandate
         test::a_delegate_brings_cash_home_even_after_the_mandate_ends
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.39s
RED    M58 writer: no sale after the mandate
         test::every_term_of_the_mandate_binds
         test::random_offers_never_leave_the_mandate
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.43s
RED    M59 writer: last expiry block
         test::every_term_of_the_mandate_binds
         test::random_offers_never_leave_the_mandate
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.60s
RED    M60 writer: budget
         test::a_ladder_is_written_whole_or_not_at_all
         test::every_term_of_the_mandate_binds
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.39s
RED    M61 writer: budget is used up
         test::a_delegate_brings_cash_home_even_after_the_mandate_ends
         test::a_delegate_offers_and_the_money_comes_home_or_buys_bitcoin
         test::a_ladder_is_one_signature_and_each_put_needs_its_own_payment
         test::a_ladder_is_written_whole_or_not_at_all
         test result: FAILED. 7 passed; 7 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.49s
RED    M62 writer: price ceiling
         test::every_term_of_the_mandate_binds
         test::random_offers_never_leave_the_mandate
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.99s
RED    M63 writer: premium floor
         test::a_ladder_is_written_whole_or_not_at_all
         test::every_term_of_the_mandate_binds
         test::random_offers_never_leave_the_mandate
         test result: FAILED. 11 passed; 3 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.88s
RED    M64 writer: the owner's Bitcoin addresses only
         test::a_delegate_offers_and_the_money_comes_home_or_buys_bitcoin
         test::a_ladder_is_one_signature_and_each_put_needs_its_own_payment
         test::a_ladder_is_written_whole_or_not_at_all
         test::every_term_of_the_mandate_binds
         test result: FAILED. 9 passed; 5 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.22s
RED    M65 writer: an address is used once
         test::a_delegate_offers_and_the_money_comes_home_or_buys_bitcoin
         test::a_ladder_is_one_signature_and_each_put_needs_its_own_payment
         test::a_ladder_is_written_whole_or_not_at_all
         test::every_term_of_the_mandate_binds
         test result: FAILED. 10 passed; 4 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.69s
RED    M66 writer: the owner signs a mandate
         test::a_delegate_signs_nothing_but_the_three_calls
         test::revoke_and_a_new_owner_end_the_mandate
         test result: FAILED. 12 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.25s
RED    M67 writer: the owner signs a revoke
         test::a_delegate_signs_nothing_but_the_three_calls
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.35s
RED    M68 writer: the owner signs a new owner
         test::a_delegate_signs_nothing_but_the_three_calls
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.38s
RED    M69 writer: a new owner ends the mandate
         test::revoke_and_a_new_owner_end_the_mandate
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.37s
RED    M70 writer: a delegate is not the account, puts or cash
         test::a_mandate_that_cannot_work_is_refused
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.38s
RED    M71 writer: budget bound
         test::a_mandate_that_cannot_work_is_refused
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.38s
RED    M72 writer: an offer voids a mandate signed before it
         test::a_mandate_signed_before_an_offer_or_a_revoke_is_void
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.41s
RED    M73 writer: a revoke voids a mandate signed before it
         test::a_mandate_signed_before_an_offer_or_a_revoke_is_void
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.37s
RED    M74 writer: a mandate voids another signed beside it
         test::a_mandate_signed_before_an_offer_or_a_revoke_is_void
         test result: FAILED. 13 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.41s
GREEN  headers: all guards restored
         test result: ok. 14 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 1.35s
GREEN  puts: all guards restored
         test result: ok. 16 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 36.71s
GREEN  writer: all guards restored
         test result: ok. 14 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 2.43s
```

M37 and M39 go red through the token: without the contract's own `require_auth`, the cash transfer asks for a signature the call no longer declares.
