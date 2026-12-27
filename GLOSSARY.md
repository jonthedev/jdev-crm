# JDev CRM

The private books of JDev Online — a single-user B2B CRM. One bounded context covering the commercial relationships, hour tracking, and invoicing that run the business.

## Language

### Commercial structure

**Client**:
A business JDev Online bills for work. Holds the **Day Cap** and the **Rate Tier** label; commercial figures live on its **Engagements**.
_Avoid_: customer, account

**Engagement**:
A work arrangement with a **Client** — the unit that carries the **Retainer**, **Covered Hours**, and **Overflow Rate**.
_Avoid_: project, contract

**Retainer**:
A fixed monthly amount an **Engagement** bills regardless of delivered hours; it includes the **Covered Hours**. Billed flat — never prorated.
_Avoid_: subscription, monthly fee

**Covered Hours**:
The monthly hours an **Engagement**'s **Retainer** includes; work within them is not billed separately.
_Avoid_: included hours, retainer hours

**Overflow**:
Billable work beyond an **Engagement**'s **Covered Hours**.
_Avoid_: extra hours, overtime

**Overflow Rate**:
One of two rates (low, high) an **Engagement** bills **Overflow** at. Which applies when is a deliberately open decision — nothing may assume a rule.
_Avoid_: hourly rate, tier rate

**Rate Tier**:
A display label on a **Client** — relationship or market. Never an input to money math.
_Avoid_: pricing tier

**Client-Day**:
A calendar day on which work is done for a **Client**. The unit the **Day Cap** counts.
_Avoid_: workday, day rate

**Day Cap**:
The maximum **Client-Days** per week a **Client** allows, enforced across all that client's **Engagements**.
_Avoid_: weekly limit, max days

### Hours entries

**Billable**:
The entry intent meaning hours are meant to be invoiced. The opposite of **Gift**.
_Avoid_: chargeable, invoiceable

**Gift**:
Hours deliberately not billed, chosen at entry and recorded honestly in the books. Gifts never appear on an **Invoice**.
_Avoid_: free work, discount, pro bono

### Invoicing

**Billing Period**:
The calendar month an **Invoice** covers — the month the work was done, not the month it was billed.
_Avoid_: invoice month, work month

**Invoice**:
A legal payment document a **Client** receives for one **Billing Period**. Created as a draft; once sent it is numbered and immutable.
_Avoid_: bill, payment request

**Invoice Line**:
One row on an **Invoice** — **Retainer**, **Overflow**, or a reimbursable cost — with its amount. Snapshots the classification at generation time.
_Avoid_: line item, position

**Factuurdatum**:
The legally required issue date printed on an **Invoice** under Dutch invoicing rules.
_Avoid_: creation date, invoice date

**Credit Invoice**:
A correction **Invoice** that reverses part or all of an earlier invoice and references it. Sent invoices are never deleted or renumbered.
_Avoid_: refund, credit note

**BTW Rate**:
The VAT percentage stored on every **Invoice**: 21% for NL clients, 0% under **Reverse-charge** or for non-EU clients.
_Avoid_: VAT rate

**Reverse-charge (BTW verlegd)**:
The EU B2B arrangement where the **Client** accounts for the VAT: the **Invoice** shows a 0% **BTW Rate** and states BTW verlegd.
_Avoid_: VAT exemption, export

**VAT Regime**:
The BTW classification derived from a **Client**'s country — `nl_21`,
`eu_reverse_charge`, or `non_eu_zero` — snapshotted onto each **Invoice**
alongside the **BTW Rate** (ADR-016).
_Avoid_: VAT status, tax class

**Set-aside**:
The configurable percentage of income reserved for taxes — default 40%. An approximation, clearly labeled; never a tax filing.
_Avoid_: tax reserve, savings percentage
