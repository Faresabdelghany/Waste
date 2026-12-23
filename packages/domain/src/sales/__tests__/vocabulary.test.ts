// The sales pipeline's vocabulary (M9 of #293), held to the shape every vocabulary module keeps (src/__tests__/vocabulary.ts).
import { defineVocabularyTests } from "../../__tests__/vocabulary"
import * as vocabulary from "../vocabulary"

defineVocabularyTests("sales", vocabulary, vocabulary.SALES_VOCABULARIES, { QUOTABLE_LEAD_STATUSES: "LEAD_STATUSES" })
