function hideEverySecondCharacter(text) {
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

function hideEveryThirdWord(text) {
    const words = text.split(/\s+/);

    return words.filter((word, index) => {
        return index % 3 !== 2;
    }).join(" ");
}

function hideNumbers(text) {
    return text.replace(/\d/g, "");
}

function hideSpecialCharacters(text) {
    return text.replace(/[^\p{L}\p{N}\s]/gu, "");
}

function convertToLowercase(text) {
    return text.toLowerCase();
}

function convertToUppercase(text) {
    return text.toUpperCase();
}

function reverseText(text) {
    return [...text].reverse().join("");
}

const rules = [
    {
        name: 'hideEverySecondCharacter',
        description: 'Every second character is removed',
        apply: hideEverySecondCharacter,
    },
    {
        name: 'hideEverySecondWord',
        description: 'Every second word is removed',
        apply: hideEverySecondWord,
    },
    {
        name: 'hideEveryThirdWord',
        description: 'Every third word is removed',
        apply: hideEveryThirdWord,
    },
    {
        name: 'hideNumbers',
        description: 'Numbers are removed',
        apply: hideNumbers,
    },
    {
        name: 'hideSpecialCharacters',
        description: 'Special characters are removed',
        apply: hideSpecialCharacters,
    },
    {
        name: 'convertToLowercase',
        description: 'All letters are lowercase',
        apply: convertToLowercase,
    },
    {
        name: 'convertToUppercase',
        description: 'All letters are uppercase',
        apply: convertToUppercase,
    },
    {
        name: 'reverseText',
        description: 'The message is reversed',
        apply: reverseText,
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
