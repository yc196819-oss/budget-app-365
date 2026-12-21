// Words that say a line is a loan or a mortgage, the way banks write them
// (also cut short: "הלו.", "משכנ."). In a file of its own: both the import
// (statement.js) and the monthly payments (recurring.js) need them. Pure.
export const MORTGAGE = /משכנת|משכנ(?![א-ת])|(?:^|\s)משכ(?![א-ת])|mortgage/i;
const LOAN_ONLY = /הלוו?א(?:ה|ות|ת)|(?:^|\s)הלו(?=[.'׳])|מימון ישיר|(?:ישראכרט|כאל|מקס|max)\s+מימון|\bloan\b/i;
export const LOAN = new RegExp(LOAN_ONLY.source + '|' + MORTGAGE.source, 'i');
// Without such a word: a business that lends (a bank, a finance company, a
// free-loan fund). Anything else is only asked "what is this?".
export const LENDER = /בנק|פיננס|מימון|אשראי|גמ["״']?ח|הלווא|מלוו/;
