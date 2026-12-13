package practice

// Sample retains the denominator so combined rates are weighted by evidence.
type Sample struct {
	Count, Total int64
}

func (s Sample) Percent() *float64 {
	if s.Total == 0 {
		return nil
	}
	value := 100 * float64(s.Count) / float64(s.Total)
	return &value
}

func (s *Sample) Add(count, total int64) {
	s.Count += count
	s.Total += total
}

type Ratings struct {
	Again int64 `json:"again"`
	Hard  int64 `json:"hard"`
	Good  int64 `json:"good"`
	Easy  int64 `json:"easy"`
}

type Assessments struct {
	Initial             Ratings
	Recovered, Attempts int64
}

type RecallMetrics struct {
	FirstSuccess, FirstFailure, Recovery, FinalSuccess Sample
	Retries                                            int64
}

func (a Assessments) Recall() RecallMetrics {
	success := a.Initial.Hard + a.Initial.Good + a.Initial.Easy
	initial := success + a.Initial.Again
	// Only Again repeats and the first successful retry ends that card.
	return RecallMetrics{
		FirstSuccess: Sample{success, initial}, FirstFailure: Sample{a.Initial.Again, initial},
		Recovery: Sample{a.Recovered, a.Initial.Again}, FinalSuccess: Sample{success + a.Recovered, initial},
		Retries: a.Attempts - initial,
	}
}
