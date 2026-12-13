package practice

import "testing"

func TestRecallSamples(t *testing.T) {
	empty := Assessments{}.Recall()
	for _, sample := range []Sample{empty.FirstSuccess, empty.FirstFailure, empty.Recovery, empty.FinalSuccess} {
		if sample.Percent() != nil {
			t.Fatal("empty sample has a percentage")
		}
	}
	perfect := Assessments{Initial: Ratings{Hard: 1}, Attempts: 1}.Recall()
	if perfect.Recovery.Percent() != nil || *perfect.FirstSuccess.Percent() != 100 {
		t.Fatal(perfect)
	}
	partial := Assessments{Initial: Ratings{Again: 4, Hard: 2, Good: 10, Easy: 2}, Recovered: 2, Attempts: 22}.Recall()
	if partial.FirstSuccess != (Sample{14, 18}) || partial.FirstFailure != (Sample{4, 18}) ||
		*partial.Recovery.Percent() != 50 || partial.FinalSuccess != (Sample{16, 18}) || partial.Retries != 4 {
		t.Fatal(partial)
	}
	var combined Sample
	combined.Add(1, 1)
	combined.Add(0, 9)
	if *combined.Percent() != 10 {
		t.Fatal(combined)
	}
}
