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
    const words = text.split(/\s+/);

    for (let i = 0; i < words.length; i++) {
        if (i % 2 === 0) {
            result += words[i] + " ";
        }
    }
    return result;
}

const rules = [
    {
        name: 'hideEverySecondSign',
        description: 'Every second sign is removed',
        apply: hideEverySecondSign,
    },
    {
        name: 'hideEverySecondWord',
        description: 'Every second word is removed',
        apply: hideEverySecondWord,
    },
];

/**
 * Returns all rules without the apply function. The list is safe to send to players.
 */
function getRuleOptions() {
    return rules.map(({name, description}) => {
        return {name, description};
    });
}

function getRuleByName(name) {
    return rules.find((rule) => {
        return rule.name === name;
    });
}

export {rules, getRuleByName, getRuleOptions};
