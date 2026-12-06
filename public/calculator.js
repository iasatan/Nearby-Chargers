const calcIds = ["price", "minutes", "power", "fee", "parking", "free"];
const calcInputs = Object.fromEntries(calcIds.map(id => [id, document.getElementById(`calc-${id}`)]));
const calcResult = document.getElementById("calc-result");
const calcFormat = (value, digits = 0) => `${new Intl.NumberFormat("hu-HU", { maximumFractionDigits: digits }).format(value)}`;

function calcRead(id) {
    const value = Number.parseFloat(calcInputs[id].value);
    return Number.isFinite(value) && value >= 0 ? value : null;
}

function calcUpdate() {
    const price = calcRead("price"), minutes = calcRead("minutes"), power = calcRead("power");
    const fee = calcRead("fee") ?? 0, parking = calcRead("parking") ?? 0;
    calcResult.replaceChildren();
    if (price === null || !minutes || !power) return;
    const hours = minutes / 60;
    const energy = power * hours;
    const energyCost = price * energy;
    const parkingCost = parking * Math.max(0, hours - (calcRead("free") ?? 0));
    const total = energyCost + fee + parkingCost;
    for (const [label, value] of [
        ["Bruttó kWh ár", `${calcFormat(total / energy, 1)} Ft/kWh`],
        ["Teljes költség", `${calcFormat(total)} Ft`],
        ["Töltött energia", `${calcFormat(energy, 1)} kWh`],
        ["Energia", `${calcFormat(energyCost)} Ft`],
        ["Kényelmi díj", `${calcFormat(fee)} Ft`],
        ["Parkolás", `${calcFormat(parkingCost)} Ft`]
    ]) {
        const group = document.createElement("div");
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = value;
        group.append(term, description);
        calcResult.append(group);
    }
}

const calcParams = new URLSearchParams(location.search);
for (const id of ["price", "power", "fee", "parking"]) {
    const value = Number.parseFloat(calcParams.get(id));
    if (Number.isFinite(value) && value >= 0) calcInputs[id].value = String(value);
}
if (calcParams.get("name")) document.getElementById("calc-charger").textContent = `Töltő: ${calcParams.get("name")}`;
document.getElementById("calc-form").addEventListener("input", calcUpdate);
calcUpdate();

document.getElementById("calc-back").addEventListener("click", event => {
    if (document.referrer.startsWith(location.origin) && history.length > 1) {
        event.preventDefault();
        history.back();
    }
});
