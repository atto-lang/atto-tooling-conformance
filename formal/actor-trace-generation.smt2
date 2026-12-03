; ATTO-061/062: bounded trace-consumer identity and retirement model.
; This is NOT a runtime proof. The input witness must be authenticated by
; the producer, and events are assumed totally ordered by the trace source.
; Two distinct actor slots, two incarnations, reused event IDs (1 or 2).
; At most one outstanding receive per slot. Ints are bounded explicitly.
(set-logic QF_LIA)
(declare-const epoch0 Int)
(declare-const epoch1 Int)
(declare-const id0 Int)
(declare-const id1 Int)
(declare-const live0 Bool)
(declare-const live1 Bool)
(declare-const actor Int)
(declare-const epoch Int)
(declare-const event Int)
(declare-const authenticated Bool)
(assert (and (<= 1 epoch0) (<= epoch0 2) (<= 1 epoch1) (<= epoch1 2)))
(assert (and (<= 1 id0) (<= id0 2) (<= 1 id1) (<= id1 2)))
(assert (and (<= 0 actor) (<= actor 1) (<= 1 epoch) (<= epoch 2) (<= 1 event) (<= event 2)))
(define-fun match0 () Bool (and authenticated (= actor 0) (= epoch epoch0) (= event id0) live0))
(define-fun match1 () Bool (and authenticated (= actor 1) (= epoch epoch1) (= event id1) live1))
(define-fun next0 () Bool (and live0 (not match0)))
(define-fun next1 () Bool (and live1 (not match1)))
(define-fun count ((a Bool) (b Bool)) Int (+ (ite a 1 0) (ite b 1 0)))
; U1: mismatched generation cannot retire the named slot.
(push)
(assert (or (and (= actor 0) (not (= epoch epoch0)) (not (= next0 live0))) (and (= actor 1) (not (= epoch epoch1)) (not (= next1 live1)))))
(check-sat)
(pop)
; U2: no cross-actor retirement, even if local IDs coincide.
(push)
(assert (or (and (= actor 0) (not (= next1 live1))) (and (= actor 1) (not (= next0 live0)))))
(check-sat)
(pop)
; U3: unauthenticated evidence cannot change either slot.
(push)
(assert (not authenticated))
(assert (or (not (= live0 next0)) (not (= live1 next1))))
(check-sat)
(pop)
; U4: mismatched local ID cannot retire the named slot.
(push)
(assert (or (and (= actor 0) (not (= event id0)) match0) (and (= actor 1) (not (= event id1)) match1)))
(check-sat)
(pop)
; U5: accepted event retires exactly one live slot; rejected event retires none.
(push)
(assert (not (= (- (count live0 live1) (count next0 next1)) (ite (or match0 match1) 1 0))))
(check-sat)
(pop)
; U6: repeated event is rejected after its first consumption.
(push)
(assert (or match0 match1))
(assert (or (and authenticated (= actor 0) (= epoch epoch0) (= event id0) next0) (and authenticated (= actor 1) (= epoch epoch1) (= event id1) next1)))
(check-sat)
(pop)
; S1 mutation control: omitting generation admits an old completion into a new slot.
(push)
(assert (and authenticated (= actor 0) live0 (= epoch0 2) (= epoch 1) (= event id0)))
(assert (not match0))
(check-sat)
(pop)
; S2 mutation control: omitting actor identity admits a foreign completion.
(push)
(assert (and authenticated (= actor 1) live0 (= epoch epoch0) (= event id0)))
(assert (not match0))
(check-sat)
(pop)
; S3 mutation control: omitting live flag admits duplicate retirement.
(push)
(assert (and authenticated (= actor 0) (not live0) (= epoch epoch0) (= event id0)))
(assert (not match0))
(check-sat)
(pop)
; S4 non-vacuity: legitimate current-generation event retires only its own slot.
(push)
(assert (and live0 live1 match0 (not next0) next1))
(check-sat)
(pop)
