function hideEverySecondSign(text) {
    let result = "";
    for (let i = 0; i < text.length; i++) {
        if (i % 2 === 0) {
            result += text.charAt(i);
        }
    }
    return result;
}

function hideEverySecondWord(text) {
    let result = "";
    const words = text.split(" ");

    for (let i = 0; i < words.length; i++) {
        if (i % 2 === 0) {
            result += words[i] + " ";
        }
    }
    return result;
}

const rules = [
    {name: 'hideEverySecondWord', apply: hideEverySecondWord},
    {name: 'hideEverySecondSign', apply: hideEverySecondSign},
];

function getRuleByName(name) {
    return rules.find((rule) => {
        return rule.name === name;
    });
}

module.exports = {rules, getRuleByName};
